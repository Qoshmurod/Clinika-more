import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { EntityManager } from 'typeorm';
import { daysBetween, exactUse, normDeduction, roundedWant } from '../../modules/lab-control/domain/reagent-control';
import { ReagentControlRun, ReagentNorm, ReagentNormRun, ReagentWriteoff } from '../../modules/lab-control/entities/reagent-control.entities';
import { LINE_QTY_SQL, REGISTERED_FROM_SQL } from '../../modules/lab-control/registered-tests';
import { LabTestRange } from '../../modules/lab-reports/entities/lab-test-range.entity';
import { LabTest } from '../../modules/lab-reports/entities/lab-test.entity';
import { ServiceLabTest } from '../../modules/lab-reports/entities/service-lab-test.entity';
import { formatSampleBarcode } from '../../modules/lab-samples/domain/sample-rules';
import { LabSample } from '../../modules/lab-samples/entities/lab-sample.entity';
import { fefoConsume } from '../../modules/reagents/domain/lots';
import { roundQty, stockLevel } from '../../modules/reagents/domain/stock-level';
import { ReagentLot } from '../../modules/reagents/entities/reagent-lot.entity';
import { ReagentMovement, ReagentMovementSource, ReagentMovementType } from '../../modules/reagents/entities/reagent-movement.entity';
import { Reagent } from '../../modules/reagents/entities/reagent.entity';
import { formatActNumber, KIND_LABEL } from '../../modules/sampling-acts/domain/act-rules';
import { LabSampleObject } from '../../modules/sampling-acts/entities/lab-sample-object.entity';
import { SamplingAct } from '../../modules/sampling-acts/entities/sampling-act.entity';
import { MedicalService } from '../../modules/services/entities/service.entity';
import { User } from '../../modules/users/entities/user.entity';
import { DEMO_LAB_TESTS, DEMO_REAGENTS, DEMO_SAMPLING_ACTS, DemoReagent } from './demo-lab.data';

const logger = new Logger('DemoLabSeeder');

const DAY_MS = 86_400_000;
const DEMO_DAYS = 60;
const SAMPLE_DAYS = 5;

/**
 * Invented laboratory history on top of the demo visits: warehouse receipts with prices, norms, their daily
 * deductions, control runs, a write-off, samples and sampling acts, so every warehouse report has content.
 * Uses the same calculation functions as the app. Skipped when the warehouse already holds anything.
 */
export const seedDemoLab = async (manager: EntityManager, tz: string): Promise<void> => {
  if ((await manager.getRepository(Reagent).count()) > 0) {
    logger.log('Demo laboratory data skipped (the warehouse is not empty)');
    return;
  }
  const services = new Map((await manager.getRepository(MedicalService).find()).map((s) => [s.code, s]));
  if (!services.has('LAB-001')) return;
  const userId = async (login: string) => (await manager.getRepository(User).findOne({ where: { login } }))?.id ?? null;
  const ctx: Ctx = {
    manager,
    tz,
    services,
    laborant: await userId('doctor04'),
    head: await userId('labhead01'),
    today: formatInTimeZone(new Date(), tz, 'yyyy-MM-dd'),
  };
  await seedLabTests(ctx);
  await seedWarehouse(ctx);
  await seedPatientSamples(ctx);
  await seedSamplingActs(ctx);
  logger.log(`Demo laboratory: ${DEMO_REAGENTS.length} reagents, ${DEMO_SAMPLING_ACTS.length} sampling acts`);
};

interface Ctx {
  manager: EntityManager;
  tz: string;
  services: Map<string, MedicalService>;
  laborant: string | null;
  head: string | null;
  today: string;
}

const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const at = (ctx: Ctx, day: string, time: string): Date => fromZonedTime(`${day}T${time}:00`, ctx.tz);

const seedLabTests = async ({ manager, services }: Ctx): Promise<void> => {
  const repo = manager.getRepository(LabTest);
  if ((await repo.count()) > 0) return;
  for (const [i, t] of DEMO_LAB_TESTS.entries()) {
    const test = await repo.save(repo.create({ code: t.code, name: t.name, unit: t.unit, resultType: 'NUMBER', decimals: t.decimals, sortOrder: i }));
    await manager.getRepository(LabTestRange).insert(t.ranges.map((r) => ({ testId: test.id, ...r })));
    await manager.getRepository(ServiceLabTest).insert({ serviceId: services.get(t.service)!.id, testId: test.id, sortOrder: i });
  }
};

const seedWarehouse = async (ctx: Ctx): Promise<void> => {
  const { manager, services, today } = ctx;
  const first = addDays(today, -DEMO_DAYS);
  const days = daysBetween(first, addDays(today, -1), DEMO_DAYS + 1);
  const labDepartment = services.get('LAB-001')!.departmentId;

  // Control runs: two of each analysis every Monday.
  const controls = new Map<string, number>();
  for (const day of days.filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 1)) {
    for (const code of ['LAB-001', 'LAB-003']) {
      const serviceId = services.get(code)!.id;
      controls.set(`${day}|${serviceId}`, 2);
      await manager.getRepository(ReagentControlRun).insert({
        id: randomUUID(), day, serviceId, runs: 2, note: 'Haftalik nazorat', createdById: ctx.laborant, createdAt: at(ctx, day, '08:30'),
      });
    }
  }
  const rows = await manager.query<{ day: string; service_id: string; tests: string }[]>(
    `SELECT to_char(t.queue_date, 'YYYY-MM-DD') AS day, qts.service_id, sum(${LINE_QTY_SQL}) AS tests ${REGISTERED_FROM_SQL} GROUP BY 1, 2`,
  );
  const tests = new Map(rows.map((r) => [`${r.day}|${r.service_id}`, Number(r.tests)]));

  for (const item of DEMO_REAGENTS) await seedReagent(ctx, item, labDepartment, days, tests, controls);
};

const seedReagent = async (
  ctx: Ctx,
  item: DemoReagent,
  departmentId: string,
  days: string[],
  tests: Map<string, number>,
  controls: Map<string, number>,
): Promise<void> => {
  const { manager, services } = ctx;
  const norms = Object.entries(item.norms).map(([code, perTest]) => ({ serviceId: services.get(code)!.id, perTest }));
  const use = days.map((day) => {
    const lines = norms.map((n) => ({ perTest: n.perTest, tests: tests.get(`${day}|${n.serviceId}`) ?? 0, controls: controls.get(`${day}|${n.serviceId}`) ?? 0 }));
    return { day, tests: lines.reduce((s, l) => s + l.tests, 0), controls: lines.reduce((s, l) => s + l.controls, 0), exact: exactUse(lines) };
  });
  const total = Math.max(1, use.reduce((s, u) => s + u.exact, 0));
  const pack = (share: number) => Math.max(1, Math.ceil((total * share) / item.pack)) * item.pack;

  const started = at(ctx, addDays(days[0], -1), '09:00');
  const reagent = await manager.getRepository(Reagent).save({
    name: item.name, unit: item.unit, departmentId, quantity: 0, minQuantity: roundQty(pack(0.1)), alertLevel: 0, note: null, isActive: true, createdById: ctx.head, createdAt: started,
  });
  if (norms.length) {
    await manager.getRepository(ReagentNorm).insert(
      norms.map((n) => ({ serviceId: n.serviceId, reagentId: reagent.id, amount: n.perTest, mediumLiters: null, powderGramsPerLiter: null, stage: 1, createdAt: started })),
    );
  }

  let balance = 0;
  const lots: { id: string; expiresOn: string; remaining: number }[] = [];
  const move = async (type: ReagentMovementType, change: number, createdAt: Date, extra: { note?: string; source?: ReagentMovementSource; unitPrice?: number; createdById?: string | null }): Promise<string> => {
    balance = roundQty(balance + change);
    const id = randomUUID();
    await manager.getRepository(ReagentMovement).insert({
      id, reagentId: reagent.id, type, change, balanceAfter: balance, note: extra.note ?? null, unitPrice: extra.unitPrice ?? null, source: extra.source ?? null, createdById: extra.createdById ?? null, createdAt,
    });
    if (change < 0) {
      lots.sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
      for (const take of fefoConsume(lots, -change).takes) {
        const lot = lots.find((l) => l.id === take.id)!;
        lot.remaining = roundQty(lot.remaining - take.quantity);
      }
    }
    return id;
  };
  const receive = async (quantity: number, unitPrice: number, createdAt: Date, lotNumber: string, expiresOn: string): Promise<void> => {
    const movementId = await move(ReagentMovementType.IN, quantity, createdAt, { note: 'Yetkazib beruvchidan (namuna)', unitPrice, createdById: ctx.laborant });
    const id = randomUUID();
    await manager.getRepository(ReagentLot).insert({ id, reagentId: reagent.id, lotNumber, expiresOn, receivedQty: quantity, remainingQty: quantity, movementId, createdById: ctx.laborant, createdAt });
    lots.push({ id, expiresOn, remaining: quantity });
  };

  await receive(pack(0.75), item.price, started, 'DEMO-01', addDays(ctx.today, item.expiresIn));
  let exactTotal = 0;
  let accounted = 0;
  const middle = Math.floor(days.length / 2);
  for (const [i, u] of use.entries()) {
    if (i === middle) await receive(pack(item.low ? 0.3 : 0.7), Math.round(item.price * 1.05), at(ctx, u.day, '10:00'), 'DEMO-02', addDays(ctx.today, 300));
    if (!norms.length) continue;
    exactTotal += u.exact;
    const { deducted, shortfall } = normDeduction(roundedWant(exactTotal, accounted), balance);
    accounted = roundQty(accounted + deducted + shortfall);
    const createdAt = at(ctx, addDays(u.day, 1), '01:10');
    const note = `Me’yor bo‘yicha sarf: ${u.day}, ${u.tests} ta tahlil${u.controls ? ` + ${u.controls} ta nazorat` : ''}`;
    const movementId = deducted > 0 ? await move(ReagentMovementType.OUT, -deducted, createdAt, { note, source: 'NORM' }) : null;
    await manager.getRepository(ReagentNormRun).insert({
      id: randomUUID(), day: u.day, reagentId: reagent.id, tests: u.tests, controls: u.controls, expected: u.exact, deducted, shortfall, movementId, createdAt,
    });
  }

  if (item.writeoff) {
    const requested = at(ctx, addDays(ctx.today, -1), '15:00');
    const base = { reagentId: reagent.id, quantity: item.pack, requestedById: ctx.laborant, requestedAt: requested };
    const decidedAt = new Date(requested.getTime() + 60 * 60_000);
    const movementId = await move(ReagentMovementType.OUT, -item.pack, decidedAt, { note: 'Hisobdan chiqarildi: buzilgan / shikastlangan', source: 'WRITEOFF', createdById: ctx.head });
    await manager.getRepository(ReagentWriteoff).insert([
      { ...base, reason: 'DAMAGED', note: 'Qadoq yorilgan', status: 'APPROVED', decidedById: ctx.head, decidedAt, movementId },
      { ...base, reason: 'SPILLED', note: 'Tasdiq kutmoqda', status: 'PENDING', requestedAt: decidedAt },
    ]);
  }
  for (const l of lots) await manager.getRepository(ReagentLot).update(l.id, { remainingQty: l.remaining });
  await manager.getRepository(Reagent).update(reagent.id, { quantity: balance, alertLevel: stockLevel(balance, reagent.minQuantity) });
};

/** One labelled sample per laboratory ticket of the last days: finished days are ready, today's are still in work. */
const seedPatientSamples = async (ctx: Ctx): Promise<void> => {
  const { manager, today } = ctx;
  const tickets = await manager.query<{ id: string; day: string; patient_id: string; created_at: Date; names: string }[]>(
    `SELECT t.id, to_char(t.queue_date, 'YYYY-MM-DD') AS day, t.patient_id, t.created_at, string_agg(qts.service_name, ', ') AS names
       FROM queue_tickets t JOIN departments d ON d.id = t.department_id AND d.code = 'LAB' JOIN queue_ticket_services qts ON qts.ticket_id = t.id
      WHERE t.status = 'COMPLETED' AND t.queue_date >= $1 GROUP BY t.id ORDER BY t.created_at`,
    [addDays(today, -SAMPLE_DAYS)],
  );
  const seq = new Map<string, number>();
  for (const [i, t] of tickets.entries()) {
    seq.set(t.day, (seq.get(t.day) ?? 0) + 1);
    const received = new Date(Math.min(t.created_at.getTime() + 10 * 60_000, Date.now()));
    const done = t.day !== today;
    const started = done || i % 2 === 0 ? new Date(Math.min(received.getTime() + 25 * 60_000, Date.now())) : null;
    await manager.getRepository(LabSample).insert({
      barcode: formatSampleBarcode(t.day, seq.get(t.day)!), patientId: t.patient_id, queueTicketId: t.id, sampleType: t.names === 'Siydik tahlili' ? 'Siydik' : 'Qon',
      status: done ? 'READY' : started ? 'IN_ANALYSIS' : 'RECEIVED', receivedAt: received, receivedById: ctx.laborant,
      analysisStartedAt: started, analysisStartedById: started ? ctx.laborant : null,
      readyAt: done ? new Date(received.getTime() + (90 + (i % 5) * 20) * 60_000) : null, readyById: done ? ctx.laborant : null,
    });
  }
  await bumpSampleCounters(manager, seq);
};

const bumpSampleCounters = async (manager: EntityManager, seq: Map<string, number>): Promise<void> => {
  for (const [day, last] of seq) {
    await manager.query(
      `INSERT INTO lab_sample_counters (day, last_number) VALUES ($1, $2) ON CONFLICT (day) DO UPDATE SET last_number = GREATEST(lab_sample_counters.last_number, EXCLUDED.last_number)`,
      [day, last],
    );
  }
};

const seedSamplingActs = async (ctx: Ctx): Promise<void> => {
  const { manager, today } = ctx;
  if ((await manager.getRepository(SamplingAct).count()) > 0) return;
  const perYear = new Map<number, number>();
  for (const a of DEMO_SAMPLING_ACTS) {
    const day = addDays(today, -a.daysAgo);
    const year = Number(day.slice(0, 4));
    perYear.set(year, (perYear.get(year) ?? 0) + 1);
    const deliveredAt = at(ctx, day, '11:00');
    const act = await manager.getRepository(SamplingAct).save({
      actNumber: formatActNumber(year, perYear.get(year)!), contractId: null, organization: a.organization, objectName: a.objectName, address: a.address,
      sampledAt: at(ctx, day, '09:30'), deliveredAt, conditions: 'Sovutgich sumkada, +4 °C', reason: 'Ishlab chiqarish nazorati', note: null,
      samplerName: 'Yusupova Malika', samplerPosition: 'Laborant', representativeName: null, representativePosition: null, createdById: ctx.laborant, createdAt: deliveredAt,
    });
    const [{ last }] = await manager.query<{ last: number }[]>(`SELECT coalesce((SELECT last_number FROM lab_sample_counters WHERE day = $1), 0) AS last`, [day]);
    for (const [i, o] of a.samples.entries()) {
      const sample = await manager.getRepository(LabSample).save({
        barcode: formatSampleBarcode(day, Number(last) + i + 1), patientId: null, samplingActId: act.id, sampleType: KIND_LABEL[o.kind], note: null,
        status: i === 0 ? ('IN_ANALYSIS' as const) : ('RECEIVED' as const), receivedAt: deliveredAt, receivedById: ctx.laborant,
        analysisStartedAt: i === 0 ? at(ctx, day, '12:00') : null, analysisStartedById: i === 0 ? ctx.laborant : null,
      });
      await manager.getRepository(LabSampleObject).insert({ sampleId: sample.id, position: i + 1, ...o });
    }
    await bumpSampleCounters(manager, new Map([[day, Number(last) + a.samples.length]]));
  }
  for (const [year, last] of perYear) {
    await manager.query(
      `INSERT INTO sampling_act_counters (year, last_number) VALUES ($1, $2) ON CONFLICT (year) DO UPDATE SET last_number = GREATEST(sampling_act_counters.last_number, EXCLUDED.last_number)`,
      [year, last],
    );
  }
};
