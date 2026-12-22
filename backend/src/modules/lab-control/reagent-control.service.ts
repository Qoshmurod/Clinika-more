import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { pickUserRef } from '../../common/utils/person.util';
import { dateInTz, dayRangeToUtc } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { ControlAlertFact, ControlAlertsService } from '../control-alerts/control-alerts.service';
import { ReagentMovementType } from '../reagents/entities/reagent-movement.entity';
import { ReagentLot } from '../reagents/entities/reagent-lot.entity';
import { Reagent } from '../reagents/entities/reagent.entity';
import { ReagentsService } from '../reagents/reagents.service';
import { MedicalService } from '../services/entities/service.entity';
import { SettingsService } from '../settings/settings.service';
import { countDiff, daysBetween, exactUse, mediumPerTest, mediumUnitDivisor, normDeduction, normGiveBack, roundedWant, roundNorm, secondPersonOk, shortagePercent } from './domain/reagent-control';
import { roundQty } from '../reagents/domain/stock-level';
import { InventoryDto, InventoryQueryDto, ReagentNormQueryDto, ReagentNormsDto, UsageQueryDto, WriteoffDecisionDto, WriteoffDto, WriteoffQueryDto } from './dto/lab-control.dto';
import { ReagentInventory, ReagentInventoryLine, ReagentNorm, ReagentNormRun, ReagentNormStage, ReagentWriteoff, WriteoffReason } from './entities/reagent-control.entities';
import { LINE_QTY_SQL, REGISTERED_FROM_SQL, SITE_STAGE_REACHED_SQL, SITE_TESTS_FROM_SQL, STAGE_REACHED_SQL } from './registered-tests';

export type NormInput = { reagentId: string; amount?: number; mediumLiters?: number; powderGramsPerLiter?: number; stage?: number };
export interface NormChange {
  service: { id: string; name: string };
  lines: ControlAlertFact[];
  firstTime: boolean;
}

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface ReagentNormView {
  id: string;
  service: { id: string; name: string; code: string };
  reagent: { id: string; name: string; unit: string };
  amount: number;
  mediumLiters: number | null;
  powderGramsPerLiter: number | null;
  createdAt: Date;
}

export interface ReagentUsageRow {
  reagent: { id: string; name: string; unit: string; isActive: boolean };
  opening: number;
  received: number;
  /** Deducted by the tests' norms, by test day (the movement itself is written the next day). */
  normUsed: number;
  /** "Used" entered by hand (reagents without a norm). */
  manualUsed: number;
  writtenOff: number;
  /** Confirmed inventory counts: negative = shortage found on the shelf. */
  inventoryDiff: number;
  /** Corrections made before two-person control (or with it switched off). */
  otherAdjust: number;
  closing: number;
  /** What the registered tests needed by the norms. */
  expected: number;
  /** Needed by the norms but not in stock. */
  shortfall: number;
  tests: number;
  /** Control runs (nazorat) counted by the norms. */
  controls: number;
  lastCountAt: Date | null;
}

export interface InventoryView {
  id: string;
  status: string;
  note: string | null;
  countedBy: UserRef;
  createdAt: Date;
  confirmedBy: UserRef;
  confirmedAt: Date | null;
  cancelledAt: Date | null;
  lines: { reagentId: string; name: string; unit: string; counted: number; systemQty: number | null; currentQty: number; diff: number | null; shortagePercent: number | null }[];
  totals: { lines: number; shortageLines: number; surplusLines: number };
}

export interface WriteoffView {
  id: string;
  reagent: { id: string; name: string; unit: string };
  quantity: number;
  reason: WriteoffReason;
  note: string | null;
  status: string;
  requestedBy: UserRef;
  requestedAt: Date;
  decidedBy: UserRef;
  decidedAt: Date | null;
  decisionNote: string | null;
  lot: { id: string; lotNumber: string | null; expiresOn: string } | null;
}

export const WRITEOFF_REASON_UZ: Record<WriteoffReason, string> = {
  EXPIRED: 'muddati o‘tgan',
  DAMAGED: 'buzilgan / shikastlangan',
  SPILLED: 'to‘kilgan',
  CALIBRATION: 'kalibrovka / nazorat',
  OTHER: 'boshqa sabab',
};

/** The norm deduction never reaches further back than this. */
export const NORM_BACKFILL_DAYS = 31;

const fmt = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 }).format(n).replace(/\s/g, ' ');

/**
 * Reagent theft control: consumption norms per test with a daily automatic deduction, the usage report (expected vs
 * actual), two-person stock counts and write-offs that need a second person's approval.
 */
@Injectable()
export class ReagentControlService {
  private readonly logger = new Logger(ReagentControlService.name);
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly alerts: ControlAlertsService,
    private readonly reagents: ReagentsService,
  ) {}

  // ---------- norms ----------

  async norms(query: ReagentNormQueryDto): Promise<ReagentNormView[]> {
    const where: Record<string, string> = {};
    if (query.serviceId) where.serviceId = query.serviceId;
    if (query.reagentId) where.reagentId = query.reagentId;
    const rows = await this.dataSource.getRepository(ReagentNorm).find({ where, relations: { service: true, reagent: true }, order: { service: { name: 'ASC' }, reagent: { name: 'ASC' } } });
    return rows.map((n) => ({
      id: n.id,
      service: { id: n.service!.id, name: n.service!.name, code: n.service!.code },
      reagent: { id: n.reagent!.id, name: n.reagent!.name, unit: n.reagent!.unit },
      amount: n.amount,
      mediumLiters: n.mediumLiters,
      powderGramsPerLiter: n.powderGramsPerLiter,
      stage: n.stage,
      createdAt: n.createdAt,
    }));
  }

  /** A service's analysis stages in order (empty = the analysis has no stages). */
  async stages(serviceId: string, manager: EntityManager = this.dataSource.manager): Promise<{ position: number; name: string }[]> {
    const rows = await manager.getRepository(ReagentNormStage).find({ where: { serviceId }, order: { position: 'ASC' } });
    return rows.map((r) => ({ position: r.position, name: r.name }));
  }

  /**
   * Replaces a service's norms. Unchanged rows keep their start day (the deduction starts the day after a norm appears).
   * A culture medium norm is given as liters × g/L and stored as the per-test amount in the reagent's unit (g or kg).
   * Every change is audit-logged and reported to the security chat: a raised norm can hide stolen reagent.
   */
  async setNorms(serviceId: string, dto: ReagentNormsDto, user: AuthUser, meta: RequestMeta): Promise<ReagentNormView[]> {
    const change = await this.dataSource.transaction((manager) => this.applyNorms(manager, serviceId, dto.items, 'replace', user, meta, undefined, dto.stages));
    this.notifyNormChanges([change], user);
    return this.norms({ serviceId });
  }

  /**
   * Writes one service's norms inside `manager`'s transaction and audit-logs the change. `replace` removes the
   * service's norms that are not in `items`; `merge` keeps them (only adds and updates). Returns what changed,
   * for the NORM_CHANGED alert the caller sends after commit.
   */
  async applyNorms(
    manager: EntityManager,
    serviceId: string,
    input: NormInput[],
    mode: 'replace' | 'merge',
    user: AuthUser,
    meta: RequestMeta,
    source?: string,
    stageNames?: string[],
  ): Promise<NormChange> {
    const service = await manager.getRepository(MedicalService).findOne({ where: { id: serviceId } });
    if (!service) throw new NotFoundException('Xizmat topilmadi');
    const ids = input.map((i) => i.reagentId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException(`${service.name}: bir reagent ikki marta tanlangan`);
    const reagents = ids.length ? await manager.getRepository(Reagent).find({ where: { id: In(ids) } }) : [];
    if (reagents.length !== ids.length) throw new BadRequestException('Reagent topilmadi');
    const repo = manager.getRepository(ReagentNorm);
    const before = await repo.find({ where: { serviceId }, relations: { reagent: true } });
    const oldStages = await this.stages(serviceId, manager);
    const stageCount = Math.max(1, (stageNames ?? oldStages.map((x) => x.name)).length);
    const items = input.map((item) => {
      // removing the stages puts every line back on stage 1
      const stage = stageCount === 1 ? 1 : (item.stage ?? before.find((b) => b.reagentId === item.reagentId)?.stage ?? 1);
      if (stage > stageCount) throw new BadRequestException(`${service.name}: ${stage}-bosqich yo‘q (bosqichlar soni: ${stageCount})`);
      return { ...resolveNorm(item, reagents.find((r) => r.id === item.reagentId)!), stage };
    });
    if (mode === 'merge') {
      const over = before.filter((b) => !ids.includes(b.reagentId) && b.stage > stageCount);
      if (over.length) throw new BadRequestException(`${service.name}: bosqichlar soni ${stageCount} dan kam bo‘lmasin`);
    }
    if (stageNames) {
      const stageRepo = manager.getRepository(ReagentNormStage);
      await stageRepo.delete({ serviceId });
      if (stageNames.length) await stageRepo.insert(stageNames.map((name, i) => ({ serviceId, position: i + 1, name })));
    }
    const stagesChanged = !!stageNames && JSON.stringify(stageNames) !== JSON.stringify(oldStages.map((x) => x.name));
    const keep = new Set(ids);
    const removed = mode === 'replace' ? before.filter((b) => !keep.has(b.reagentId)) : [];
    if (removed.length) await repo.delete({ id: In(removed.map((r) => r.id)) });
    for (const item of items) {
      const old = before.find((b) => b.reagentId === item.reagentId);
      if (old) {
        if (old.amount !== item.amount || old.mediumLiters !== item.mediumLiters || old.powderGramsPerLiter !== item.powderGramsPerLiter || old.stage !== item.stage) {
          await repo.update(old.id, { amount: item.amount, mediumLiters: item.mediumLiters, powderGramsPerLiter: item.powderGramsPerLiter, stage: item.stage });
        }
      } else await repo.insert({ serviceId, ...item });
    }
    const oldNorms = before.map((b) => ({ reagentId: b.reagentId, amount: b.amount, mediumLiters: b.mediumLiters, powderGramsPerLiter: b.powderGramsPerLiter, stage: b.stage }));
    const after = mode === 'replace' ? items : [...oldNorms.filter((o) => !keep.has(o.reagentId)), ...items];
    await this.audit.log(
      {
        userId: user.id,
        action: AuditAction.UPDATE,
        module: AUDIT_MODULES.LAB_CONTROL,
        entity: 'ReagentNorm',
        entityId: serviceId,
        oldValue: { norms: oldNorms, ...(stagesChanged ? { stages: oldStages.map((x) => x.name) } : {}) },
        newValue: { norms: after, ...(stagesChanged ? { stages: stageNames } : {}), ...(source ? { source } : {}) },
        description: `Reagent norms ${source ? 'imported' : 'set'}: ${service.name}`,
        meta,
      },
      manager,
    );
    const name = (id: string) => reagents.find((r) => r.id === id)?.name ?? before.find((b) => b.reagentId === id)?.reagent?.name ?? id;
    const lines: ControlAlertFact[] = [];
    for (const item of items) {
      const old = before.find((b) => b.reagentId === item.reagentId);
      if (!old) lines.push({ label: name(item.reagentId), value: `yangi: ${fmt(item.amount)}` });
      else if (old.amount !== item.amount) lines.push({ label: name(item.reagentId), value: `${fmt(old.amount)} → ${fmt(item.amount)}` });
      if (old && old.stage !== item.stage) lines.push({ label: name(item.reagentId), value: `bosqich ${old.stage} → ${item.stage}` });
    }
    if (stagesChanged) lines.push({ label: 'Bosqichlar', value: `${oldStages.map((x) => x.name).join(', ') || '—'} → ${stageNames!.join(', ') || '—'}` });
    for (const r of removed) lines.push({ label: name(r.reagentId), value: 'olib tashlandi' });
    return { service: { id: service.id, name: service.name }, lines, firstTime: before.length === 0 };
  }

  /** Setting up a service's norms for the first time is routine; changing existing ones is what hides theft. */
  notifyNormChanges(changes: NormChange[], user: AuthUser, source?: string): void {
    const changed = changes.filter((c) => c.lines.length && !c.firstTime);
    if (!changed.length) return;
    const facts: ControlAlertFact[] = source ? [{ label: 'Manba', value: source }] : [];
    for (const c of changed) facts.push({ label: 'Xizmat', value: c.service.name }, ...c.lines.slice(0, 15));
    this.alerts.notify('NORM_CHANGED', facts.slice(0, 40), user);
  }

  /**
   * Deducts the norms of every finished day not deducted yet (from the day after a norm appeared, at most
   * NORM_BACKFILL_DAYS back). One OUT movement per reagent and day; the run row makes it idempotent.
   */
  async runDeduction(): Promise<{ days: number; movements: number; shortfalls: number }> {
    if (this.running) return { days: 0, movements: 0, shortfalls: 0 };
    this.running = true;
    try {
      const tz = await this.settings.getTimezone();
      const today = dateInTz(tz);
      const earliest = dateInTz(tz, new Date(Date.now() - NORM_BACKFILL_DAYS * 86_400_000));
      const starts = await this.dataSource.query<{ reagent_id: string; start: string }[]>(
        `SELECT reagent_id, to_char(min((created_at AT TIME ZONE $1)::date) + 1, 'YYYY-MM-DD') AS start FROM reagent_norms GROUP BY reagent_id`,
        [tz],
      );
      let days = 0;
      let movements = 0;
      let shortfalls = 0;
      for (const { reagent_id: reagentId, start } of starts) {
        const from = start > earliest ? start : earliest;
        const done = new Set(
          (await this.dataSource.query<{ day: string }[]>(`SELECT to_char(day, 'YYYY-MM-DD') AS day FROM reagent_norm_runs WHERE reagent_id = $1 AND day >= $2`, [reagentId, from])).map((r) => r.day),
        );
        for (const day of daysBetween(from, today, NORM_BACKFILL_DAYS + 2)) {
          if (day >= today || done.has(day)) continue;
          const result = await this.deductDay(reagentId, day);
          if (!result) continue;
          days += 1;
          if (result.moved) movements += 1;
          if (result.shortfall > 0) shortfalls += 1;
        }
      }
      return { days, movements, shortfalls };
    } finally {
      this.running = false;
    }
  }

  /**
   * Norm lines of one reagent on one day: per-test use × (registered and site sample tests that reached the line's stage + control
   * runs; a control run goes through every stage). Culture media use the exact
   * liters × g/L product, not the rounded stored amount.
   */
  private async dayLines(manager: EntityManager, reagent: Reagent, day: string): Promise<{ tests: number; controls: number; exact: number }> {
    const rows = await manager.query<{ amount: string; medium_liters: string | null; powder_grams_per_liter: string | null; tests: string; controls: string }[]>(
      `WITH reg AS (
         SELECT qts.service_id, ${STAGE_REACHED_SQL} AS reached, sum(${LINE_QTY_SQL}) AS tests
           ${REGISTERED_FROM_SQL}
          WHERE t.queue_date = $2 AND qts.service_id IN (SELECT service_id FROM reagent_norms WHERE reagent_id = $1)
          GROUP BY 1, 2
         UNION ALL
         SELECT ps.service_id, ${SITE_STAGE_REACHED_SQL}, sum(ps.quantity)
           ${SITE_TESTS_FROM_SQL}
          WHERE ps.day = $2 AND ps.service_id IN (SELECT service_id FROM reagent_norms WHERE reagent_id = $1)
          GROUP BY 1, 2
       ), ctl AS (
         SELECT service_id, sum(runs) AS controls FROM reagent_control_runs WHERE day = $2 AND cancelled_at IS NULL GROUP BY service_id
       )
       SELECT rn.amount, rn.medium_liters, rn.powder_grams_per_liter,
              (SELECT coalesce(sum(reg.tests), 0) FROM reg WHERE reg.service_id = rn.service_id AND reg.reached >= rn.stage) AS tests,
              coalesce(ctl.controls, 0) AS controls
         FROM reagent_norms rn
         LEFT JOIN ctl ON ctl.service_id = rn.service_id
        WHERE rn.reagent_id = $1 AND (EXISTS (SELECT 1 FROM reg WHERE reg.service_id = rn.service_id) OR ctl.controls IS NOT NULL)`,
      [reagent.id, day],
    );
    const divisor = mediumUnitDivisor(reagent.unit);
    const lines = rows.map((r) => ({
      perTest: r.medium_liters && r.powder_grams_per_liter && divisor ? mediumPerTest(Number(r.medium_liters), Number(r.powder_grams_per_liter), divisor) : Number(r.amount),
      tests: Number(r.tests),
      controls: Number(r.controls),
    }));
    return { tests: lines.reduce((s, l) => s + l.tests, 0), controls: lines.reduce((s, l) => s + l.controls, 0), exact: exactUse(lines) };
  }

  /** Takes the rounded running total of the expected use (see `roundedWant`) from the locked reagent. */
  private async takeDue(manager: EntityManager, reagent: Reagent, note: string) {
    const [tot] = await manager.query<{ expected: string; accounted: string }[]>(
      `SELECT coalesce(sum(expected), 0) AS expected, coalesce(sum(deducted + shortfall), 0) AS accounted FROM reagent_norm_runs WHERE reagent_id = $1`,
      [reagent.id],
    );
    const want = roundedWant(Number(tot.expected), Number(tot.accounted));
    const { deducted, shortfall } = normDeduction(want, reagent.quantity);
    let movementId: string | null = null;
    let stockAlert: Awaited<ReturnType<ReagentsService['recordInTransaction']>>['stockAlert'] = null;
    if (deducted > 0) {
      const res = await this.reagents.recordInTransaction(manager, reagent.id, { type: ReagentMovementType.OUT, quantity: deducted, note, source: 'NORM' }, null);
      movementId = res.movement.id;
      stockAlert = res.stockAlert;
    }
    return { deducted, shortfall, movementId, stockAlert };
  }

  private async deductDay(reagentId: string, day: string): Promise<{ moved: boolean; shortfall: number } | null> {
    let stockAlert: Awaited<ReturnType<ReagentsService['recordInTransaction']>>['stockAlert'] = null;
    const out = await this.dataSource.transaction(async (manager) => {
      // Lock the reagent first: deductions and late control runs of one reagent never interleave.
      const reagent = await manager.getRepository(Reagent).findOne({ where: { id: reagentId }, lock: { mode: 'pessimistic_write' } });
      if (!reagent) return null;
      const { tests, controls, exact } = await this.dayLines(manager, reagent, day);
      const [claim] = await manager.query<{ id: string }[]>(
        `INSERT INTO reagent_norm_runs (day, reagent_id, tests, controls, expected, deducted, shortfall) VALUES ($1, $2, $3, $4, $5, 0, 0)
         ON CONFLICT (day, reagent_id) DO NOTHING RETURNING id`,
        [day, reagentId, tests, controls, exact],
      );
      if (!claim) return null;
      const note = `Me’yor bo‘yicha sarf: ${day}, ${tests} ta tahlil${controls ? ` + ${controls} ta nazorat` : ''}`;
      const res = await this.takeDue(manager, reagent, note);
      stockAlert = res.stockAlert;
      await manager.query(`UPDATE reagent_norm_runs SET deducted = $2, shortfall = $3, movement_id = $4 WHERE id = $1`, [claim.id, res.deducted, res.shortfall, res.movementId]);
      return { moved: res.deducted > 0, shortfall: res.shortfall, reagent, tests: tests + controls, expected: res.deducted + res.shortfall };
    });
    await this.reagents.sendStockAlert(stockAlert);
    if (out && out.shortfall > 0) this.notifyShortfall(out.reagent, day, out.tests, out.expected, out.shortfall);
    return out ? { moved: out.moved, shortfall: out.shortfall } : null;
  }

  /**
   * Re-counts days that were already deducted for the reagents of a service (a control run entered late) and takes
   * the extra use at once. Days not deducted yet are left to the regular run.
   */
  async settleLate(serviceId: string, day: string): Promise<{ reagents: number; extra: number }> {
    const norms = await this.dataSource.getRepository(ReagentNorm).find({ where: { serviceId } });
    let count = 0;
    let extraTotal = 0;
    for (const norm of norms) {
      let stockAlert: Awaited<ReturnType<ReagentsService['recordInTransaction']>>['stockAlert'] = null;
      const out = await this.dataSource.transaction(async (manager) => {
        const reagent = await manager.getRepository(Reagent).findOne({ where: { id: norm.reagentId }, lock: { mode: 'pessimistic_write' } });
        if (!reagent) return null;
        const run = await manager.getRepository(ReagentNormRun).findOne({ where: { reagentId: reagent.id, day }, lock: { mode: 'pessimistic_write' } });
        if (!run) return null;
        const { tests, controls, exact } = await this.dayLines(manager, reagent, day);
        if (exact <= run.expected + 1e-9 && controls === run.controls) return null;
        await manager.query(`UPDATE reagent_norm_runs SET tests = $2, controls = $3, expected = $4 WHERE id = $1`, [run.id, tests, controls, Math.max(exact, run.expected)]);
        const res = await this.takeDue(manager, reagent, `Me’yor bo‘yicha sarf (nazorat keyin kiritildi): ${day}`);
        stockAlert = res.stockAlert;
        await manager.query(`UPDATE reagent_norm_runs SET deducted = deducted + $2, shortfall = shortfall + $3, movement_id = coalesce(movement_id, $4) WHERE id = $1`, [
          run.id,
          res.deducted,
          res.shortfall,
          res.movementId,
        ]);
        return { reagent, tests: tests + controls, taken: res.deducted + res.shortfall, shortfall: res.shortfall };
      });
      await this.reagents.sendStockAlert(stockAlert);
      if (!out) continue;
      count += 1;
      extraTotal += out.taken;
      if (out.shortfall > 0) this.notifyShortfall(out.reagent, day, out.tests, out.taken, out.shortfall);
    }
    return { reagents: count, extra: Math.round(extraTotal * 1000) / 1000 };
  }

  /**
   * Re-counts an already deducted day of a service's reagents both ways, after the stage a test stopped at changed:
   * more use is taken at once; less use first clears the day's shortfall, then goes back to stock as a NORM receipt
   * (never more than the day deducted). Days not deducted yet are left to the regular run.
   */
  async resettleDay(serviceId: string, day: string, why: string): Promise<{ reagents: number; taken: number; returned: number }> {
    const norms = await this.dataSource.getRepository(ReagentNorm).find({ where: { serviceId } });
    let count = 0;
    let taken = 0;
    let returned = 0;
    for (const norm of norms) {
      let stockAlert: Awaited<ReturnType<ReagentsService['recordInTransaction']>>['stockAlert'] = null;
      const out = await this.dataSource.transaction(async (manager) => {
        const reagent = await manager.getRepository(Reagent).findOne({ where: { id: norm.reagentId }, lock: { mode: 'pessimistic_write' } });
        if (!reagent) return null;
        const run = await manager.getRepository(ReagentNormRun).findOne({ where: { reagentId: reagent.id, day }, lock: { mode: 'pessimistic_write' } });
        if (!run) return null;
        const { tests, controls, exact } = await this.dayLines(manager, reagent, day);
        if (Math.abs(exact - run.expected) < 1e-9) return null;
        await manager.query(`UPDATE reagent_norm_runs SET tests = $2, controls = $3, expected = $4 WHERE id = $1`, [run.id, tests, controls, exact]);
        const [tot] = await manager.query<{ expected: string; accounted: string }[]>(
          `SELECT coalesce(sum(expected), 0) AS expected, coalesce(sum(deducted + shortfall), 0) AS accounted FROM reagent_norm_runs WHERE reagent_id = $1`,
          [reagent.id],
        );
        const back = normGiveBack(Number(tot.expected), Number(tot.accounted), run.shortfall, run.deducted);
        if (back.total > 0) {
          let movementId: string | null = null;
          if (back.toStock > 0) {
            const res = await this.reagents.recordInTransaction(manager, reagent.id, { type: ReagentMovementType.IN, quantity: back.toStock, note: `Me’yor qaytarildi: ${day}, ${why}`, source: 'NORM' }, null);
            movementId = res.movement.id;
          }
          await manager.query(`UPDATE reagent_norm_runs SET deducted = deducted - $2, shortfall = shortfall - $3, movement_id = coalesce(movement_id, $4) WHERE id = $1`, [
            run.id,
            back.toStock,
            back.fromShortfall,
            movementId,
          ]);
          return { returned: back.total, taken: 0 };
        }
        const res = await this.takeDue(manager, reagent, `Me’yor bo‘yicha sarf (qayta hisob): ${day}, ${why}`);
        stockAlert = res.stockAlert;
        await manager.query(`UPDATE reagent_norm_runs SET deducted = deducted + $2, shortfall = shortfall + $3, movement_id = coalesce(movement_id, $4) WHERE id = $1`, [
          run.id,
          res.deducted,
          res.shortfall,
          res.movementId,
        ]);
        return { returned: 0, taken: res.deducted + res.shortfall };
      });
      await this.reagents.sendStockAlert(stockAlert);
      if (!out) continue;
      count += 1;
      taken += out.taken;
      returned += out.returned;
    }
    return { reagents: count, taken: roundQty(taken), returned: roundQty(returned) };
  }

  /** True when the norm deduction of this day already ran for any reagent of the service. */
  async dayDeducted(serviceId: string, day: string, manager: EntityManager = this.dataSource.manager): Promise<boolean> {
    const [row] = await manager.query<{ n: string }[]>(
      `SELECT count(*) AS n FROM reagent_norm_runs nr JOIN reagent_norms rn ON rn.reagent_id = nr.reagent_id AND rn.service_id = $1 WHERE nr.day = $2`,
      [serviceId, day],
    );
    return Number(row?.n ?? 0) > 0;
  }

  private notifyShortfall(reagent: Reagent, day: string, tests: number, expected: number, shortfall: number): void {
    this.alerts.notify(
      'INVENTORY_GAP',
      [
        { label: 'Reagent', value: reagent.name },
        { label: 'Kun', value: day },
        { label: 'Tahlillar', value: tests },
        { label: 'Me’yor bo‘yicha kerak edi', value: `${fmt(expected)} ${reagent.unit}` },
        { label: 'Omborda yetmadi', value: `${fmt(shortfall)} ${reagent.unit}` },
      ],
      null,
    );
  }

  /** Per reagent over a period: received, used by norms / by hand, written off, count differences, expected use. */
  async usage(query: UsageQueryDto): Promise<{ dateFrom: string; dateTo: string; rows: ReagentUsageRow[] }> {
    const tz = await this.settings.getTimezone();
    const to = query.dateTo ?? dateInTz(tz);
    const from = query.dateFrom ?? `${to.slice(0, 8)}01`;
    if (from > to) throw new BadRequestException('dateFrom dateTo dan keyin bo‘lmasligi kerak');
    const range = dayRangeToUtc(tz, from, to);
    const rows = await this.dataSource.query<Record<string, string | boolean | Date | null>[]>(
      `SELECT r.id, r.name, r.unit, r.is_active,
              coalesce((SELECT m.balance_after FROM reagent_movements m WHERE m.reagent_id = r.id AND m.created_at < $1 ORDER BY m.created_at DESC, m.id DESC LIMIT 1), 0) AS opening,
              coalesce((SELECT m.balance_after FROM reagent_movements m WHERE m.reagent_id = r.id AND m.created_at < $2 ORDER BY m.created_at DESC, m.id DESC LIMIT 1), 0) AS closing,
              coalesce(sum(m.change) FILTER (WHERE m.type = 'IN' AND m.source IS DISTINCT FROM 'NORM'), 0) AS received,
              (SELECT coalesce(sum(nr.deducted), 0) FROM reagent_norm_runs nr WHERE nr.reagent_id = r.id AND nr.day BETWEEN $3 AND $4) AS norm_used,
              coalesce(-sum(m.change) FILTER (WHERE m.type = 'OUT' AND m.source IS NULL), 0) AS manual_used,
              coalesce(-sum(m.change) FILTER (WHERE m.type = 'OUT' AND m.source = 'WRITEOFF'), 0) AS written_off,
              coalesce(sum(m.change) FILTER (WHERE m.type = 'ADJUST' AND m.source = 'INVENTORY'), 0) AS inventory_diff,
              coalesce(sum(m.change) FILTER (WHERE m.type = 'ADJUST' AND m.source IS NULL), 0) AS other_adjust,
              (SELECT coalesce(sum(nr.expected), 0) FROM reagent_norm_runs nr WHERE nr.reagent_id = r.id AND nr.day BETWEEN $3 AND $4) AS expected,
              (SELECT coalesce(sum(nr.shortfall), 0) FROM reagent_norm_runs nr WHERE nr.reagent_id = r.id AND nr.day BETWEEN $3 AND $4) AS shortfall,
              (SELECT coalesce(sum(nr.tests), 0) FROM reagent_norm_runs nr WHERE nr.reagent_id = r.id AND nr.day BETWEEN $3 AND $4) AS tests,
              (SELECT coalesce(sum(nr.controls), 0) FROM reagent_norm_runs nr WHERE nr.reagent_id = r.id AND nr.day BETWEEN $3 AND $4) AS controls,
              (SELECT max(i.confirmed_at) FROM reagent_inventory_lines l JOIN reagent_inventories i ON i.id = l.inventory_id
                WHERE l.reagent_id = r.id AND i.status = 'CONFIRMED') AS last_count_at
         FROM reagents r
         LEFT JOIN reagent_movements m ON m.reagent_id = r.id AND m.created_at >= $1 AND m.created_at < $2
        GROUP BY r.id
        ORDER BY r.is_active DESC, r.name`,
      [range.from, range.to, from, to],
    );
    const n = (v: unknown) => Math.round(Number(v ?? 0) * 1000) / 1000;
    return {
      dateFrom: from,
      dateTo: to,
      rows: rows.map((r) => ({
        reagent: { id: String(r.id), name: String(r.name), unit: String(r.unit), isActive: r.is_active === true },
        opening: n(r.opening),
        received: n(r.received),
        normUsed: n(r.norm_used),
        manualUsed: n(r.manual_used),
        writtenOff: n(r.written_off),
        inventoryDiff: n(r.inventory_diff),
        otherAdjust: n(r.other_adjust),
        closing: n(r.closing),
        expected: n(r.expected),
        shortfall: n(r.shortfall),
        tests: Number(r.tests ?? 0),
        controls: Number(r.controls ?? 0),
        lastCountAt: r.last_count_at ? new Date(r.last_count_at as string | Date) : null,
      })),
    };
  }

  // ---------- inventory (two-person count) ----------

  async inventories(query: InventoryQueryDto): Promise<Paginated<InventoryView>> {
    const tz = await this.settings.getTimezone();
    const qb = this.inventoryQuery();
    if (query.status) qb.andWhere('i.status = :status', { status: query.status });
    if (query.dateFrom || query.dateTo) {
      const range = dayRangeToUtc(tz, query.dateFrom, query.dateTo);
      if (range.from) qb.andWhere('i.createdAt >= :from', { from: range.from });
      if (range.to) qb.andWhere('i.createdAt < :to', { to: range.to });
    }
    qb.orderBy('i.createdAt', 'DESC').skip(query.skip).take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    return paginated(rows.map(presentInventory), total, query.page, query.limit);
  }

  async inventory(id: string): Promise<InventoryView> {
    const row = await this.inventoryQuery().where('i.id = :id', { id }).getOne();
    if (!row) throw new NotFoundException('Inventarizatsiya topilmadi');
    return presentInventory(row);
  }

  /** First person: what is on the shelf. Nothing changes in stock until a second person confirms. */
  async createInventory(dto: InventoryDto, user: AuthUser, meta: RequestMeta): Promise<InventoryView> {
    const id = await this.dataSource.transaction(async (manager) => {
      await this.assertReagents(manager, dto);
      const saved = await manager.getRepository(ReagentInventory).save(manager.getRepository(ReagentInventory).create({ status: 'DRAFT', note: dto.note ?? null, countedById: user.id }));
      await manager.getRepository(ReagentInventoryLine).insert(dto.lines.map((l) => ({ inventoryId: saved.id, reagentId: l.reagentId, counted: l.counted })));
      await this.audit.log(
        { userId: user.id, action: AuditAction.CREATE, module: AUDIT_MODULES.LAB_CONTROL, entity: 'ReagentInventory', entityId: saved.id, newValue: { lines: dto.lines, note: dto.note ?? null }, description: `Stock count entered (${dto.lines.length} reagents)`, meta },
        manager,
      );
      return saved.id;
    });
    return this.inventory(id);
  }

  async updateInventory(id: string, dto: InventoryDto, user: AuthUser, meta: RequestMeta): Promise<InventoryView> {
    await this.dataSource.transaction(async (manager) => {
      const inv = await this.lockedInventory(manager, id);
      if (inv.status !== 'DRAFT') throw new ConflictException({ code: 'INVENTORY_CLOSED', message: 'Inventarizatsiya yopilgan' });
      if (inv.countedById !== user.id && !user.isSuperAdmin) throw new ForbiddenException('Sanoqni faqat uni kiritgan xodim o‘zgartiradi');
      await this.assertReagents(manager, dto);
      const old = await manager.getRepository(ReagentInventoryLine).find({ where: { inventoryId: id } });
      await manager.getRepository(ReagentInventoryLine).delete({ inventoryId: id });
      await manager.getRepository(ReagentInventoryLine).insert(dto.lines.map((l) => ({ inventoryId: id, reagentId: l.reagentId, counted: l.counted })));
      await manager.getRepository(ReagentInventory).update(id, { note: dto.note ?? null });
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.LAB_CONTROL,
          entity: 'ReagentInventory',
          entityId: id,
          oldValue: { lines: old.map((l) => ({ reagentId: l.reagentId, counted: l.counted })) },
          newValue: { lines: dto.lines, note: dto.note ?? null },
          description: 'Stock count changed',
          meta,
        },
        manager,
      );
    });
    return this.inventory(id);
  }

  /** Second person: the differences against the stock right now become ADJUST movements; shortages above the setting alert. */
  async confirmInventory(id: string, user: AuthUser, meta: RequestMeta): Promise<InventoryView> {
    const s = await this.settings.getAll();
    const alerts: Awaited<ReturnType<ReagentsService['recordInTransaction']>>['stockAlert'][] = [];
    const shortages: ControlAlertFact[] = [];
    await this.dataSource.transaction(async (manager) => {
      const inv = await this.lockedInventory(manager, id);
      if (inv.status !== 'DRAFT') throw new ConflictException({ code: 'INVENTORY_CLOSED', message: 'Inventarizatsiya yopilgan' });
      if (!secondPersonOk(inv.countedById, user)) {
        throw new ForbiddenException({ code: 'SAME_PERSON', message: 'Sanoqni boshqa xodim tasdiqlashi kerak' });
      }
      const lines = await manager.getRepository(ReagentInventoryLine).find({ where: { inventoryId: id }, order: { reagentId: 'ASC' } });
      for (const line of lines) {
        const reagent = await manager.getRepository(Reagent).findOne({ where: { id: line.reagentId }, lock: { mode: 'pessimistic_write' } });
        if (!reagent) continue;
        const diff = countDiff(reagent.quantity, line.counted);
        let movementId: string | null = null;
        if (diff !== 0) {
          const res = await this.reagents.recordInTransaction(
            manager,
            reagent.id,
            { type: ReagentMovementType.ADJUST, quantity: line.counted, note: `Inventarizatsiya: ${fmt(reagent.quantity)} → ${fmt(line.counted)} ${reagent.unit}`, source: 'INVENTORY' },
            user.id,
          );
          movementId = res.movement.id;
          alerts.push(res.stockAlert);
        }
        await manager.getRepository(ReagentInventoryLine).update(line.id, { systemQty: reagent.quantity, diff, movementId });
        const pct = shortagePercent(reagent.quantity, line.counted);
        if (diff < 0 && pct > s.inventoryGapAlertPercent) shortages.push({ label: reagent.name, value: `${fmt(diff)} ${reagent.unit} (${pct}%)` });
      }
      await manager.getRepository(ReagentInventory).update(id, { status: 'CONFIRMED', confirmedById: user.id, confirmedAt: new Date() });
      await this.audit.log(
        { userId: user.id, action: AuditAction.UPDATE, module: AUDIT_MODULES.LAB_CONTROL, entity: 'ReagentInventory', entityId: id, newValue: { status: 'CONFIRMED' }, description: 'Stock count confirmed', meta },
        manager,
      );
    });
    for (const a of alerts) await this.reagents.sendStockAlert(a);
    const view = await this.inventory(id);
    if (shortages.length) {
      this.alerts.notify(
        'INVENTORY_GAP',
        [
          { label: 'Sanadi', value: view.countedBy ? `${view.countedBy.lastName} ${view.countedBy.firstName}` : null },
          ...shortages.slice(0, 15),
          { label: 'Yana', value: shortages.length > 15 ? `${shortages.length - 15} ta reagent` : null },
        ],
        user,
      );
    }
    return view;
  }

  async cancelInventory(id: string, user: AuthUser, meta: RequestMeta): Promise<InventoryView> {
    await this.dataSource.transaction(async (manager) => {
      const inv = await this.lockedInventory(manager, id);
      if (inv.status !== 'DRAFT') throw new ConflictException({ code: 'INVENTORY_CLOSED', message: 'Inventarizatsiya yopilgan' });
      await manager.getRepository(ReagentInventory).update(id, { status: 'CANCELLED', cancelledAt: new Date() });
      await this.audit.log(
        { userId: user.id, action: AuditAction.CANCEL, module: AUDIT_MODULES.LAB_CONTROL, entity: 'ReagentInventory', entityId: id, newValue: { status: 'CANCELLED' }, description: 'Stock count cancelled', meta },
        manager,
      );
    });
    return this.inventory(id);
  }

  // ---------- write-offs ----------

  async writeoffs(query: WriteoffQueryDto): Promise<Paginated<WriteoffView>> {
    const tz = await this.settings.getTimezone();
    const qb = this.dataSource
      .getRepository(ReagentWriteoff)
      .createQueryBuilder('w')
      .innerJoin('w.reagent', 'r')
      .addSelect(['r.id', 'r.name', 'r.unit'])
      .leftJoin('w.requestedBy', 'rb')
      .addSelect(['rb.id', 'rb.firstName', 'rb.lastName'])
      .leftJoin('w.decidedBy', 'db')
      .addSelect(['db.id', 'db.firstName', 'db.lastName'])
      .leftJoin('w.lot', 'lot')
      .addSelect(['lot.id', 'lot.lotNumber', 'lot.expiresOn']);
    if (query.status) qb.andWhere('w.status = :status', { status: query.status });
    if (query.reagentId) qb.andWhere('w.reagentId = :reagentId', { reagentId: query.reagentId });
    if (query.dateFrom || query.dateTo) {
      const range = dayRangeToUtc(tz, query.dateFrom, query.dateTo);
      if (range.from) qb.andWhere('w.requestedAt >= :from', { from: range.from });
      if (range.to) qb.andWhere('w.requestedAt < :to', { to: range.to });
    }
    qb.orderBy('w.requestedAt', 'DESC').skip(query.skip).take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    return paginated(rows.map(presentWriteoff), total, query.page, query.limit);
  }

  async requestWriteoff(dto: WriteoffDto, user: AuthUser, meta: RequestMeta): Promise<WriteoffView> {
    if (dto.reason === 'OTHER' && !dto.note) throw new BadRequestException('“Boshqa sabab” uchun izoh yozing');
    const id = await this.dataSource.transaction(async (manager) => {
      const reagent = await manager.getRepository(Reagent).findOne({ where: { id: dto.reagentId } });
      if (!reagent) throw new BadRequestException('Reagent topilmadi');
      if (dto.quantity > reagent.quantity + 1e-9) {
        throw new ConflictException({ code: 'REAGENT_NOT_ENOUGH', message: `Omborda ${fmt(reagent.quantity)} ${reagent.unit} bor` });
      }
      let lot: ReagentLot | null = null;
      if (dto.lotId) {
        lot = await manager.getRepository(ReagentLot).findOne({ where: { id: dto.lotId, reagentId: reagent.id } });
        if (!lot) throw new BadRequestException('Partiya topilmadi');
        if (dto.quantity > lot.remainingQty + 1e-9) {
          throw new ConflictException({ code: 'LOT_NOT_ENOUGH', message: `Partiyada ${fmt(lot.remainingQty)} ${reagent.unit} qolgan` });
        }
      }
      const saved = await manager.getRepository(ReagentWriteoff).save(
        manager
          .getRepository(ReagentWriteoff)
          .create({ reagentId: reagent.id, quantity: dto.quantity, reason: dto.reason, note: dto.note ?? null, status: 'PENDING', requestedById: user.id, lotId: lot?.id ?? null }),
      );
      await this.audit.log(
        { userId: user.id, action: AuditAction.CREATE, module: AUDIT_MODULES.LAB_CONTROL, entity: 'ReagentWriteoff', entityId: saved.id, newValue: { reagent: reagent.name, quantity: dto.quantity, reason: dto.reason, note: dto.note ?? null, lot: lot ? { id: lot.id, lotNumber: lot.lotNumber, expiresOn: lot.expiresOn } : null }, description: `Write-off requested: ${reagent.name} ${dto.quantity} ${reagent.unit}`, meta },
        manager,
      );
      return saved.id;
    });
    return this.writeoff(id);
  }

  async approveWriteoff(id: string, dto: WriteoffDecisionDto, user: AuthUser, meta: RequestMeta): Promise<WriteoffView> {
    let stockAlert: Awaited<ReturnType<ReagentsService['recordInTransaction']>>['stockAlert'] = null;
    const info = await this.dataSource.transaction(async (manager) => {
      const w = await this.lockedWriteoff(manager, id, user);
      const res = await this.reagents.recordInTransaction(
        manager,
        w.reagentId,
        { type: ReagentMovementType.OUT, quantity: w.quantity, note: `Hisobdan chiqarildi: ${WRITEOFF_REASON_UZ[w.reason]}${w.note ? `, ${w.note}` : ''}`, source: 'WRITEOFF', lotId: w.lotId },
        user.id,
      );
      stockAlert = res.stockAlert;
      await manager.getRepository(ReagentWriteoff).update(id, { status: 'APPROVED', decidedById: user.id, decidedAt: new Date(), decisionNote: dto.note ?? null, movementId: res.movement.id });
      await this.audit.log(
        { userId: user.id, action: AuditAction.UPDATE, module: AUDIT_MODULES.LAB_CONTROL, entity: 'ReagentWriteoff', entityId: id, newValue: { status: 'APPROVED', note: dto.note ?? null }, description: `Write-off approved: ${res.reagent.name} ${w.quantity} ${res.reagent.unit}`, meta },
        manager,
      );
      return { reagent: res.reagent, w };
    });
    await this.reagents.sendStockAlert(stockAlert);
    const view = await this.writeoff(id);
    this.alerts.notify(
      'REAGENT_WRITEOFF',
      [
        { label: 'Reagent', value: info.reagent.name },
        { label: 'Miqdor', value: `${fmt(info.w.quantity)} ${info.reagent.unit}` },
        { label: 'Sabab', value: `${WRITEOFF_REASON_UZ[info.w.reason]}${info.w.note ? `: ${info.w.note}` : ''}` },
        { label: 'So‘ragan', value: view.requestedBy ? `${view.requestedBy.lastName} ${view.requestedBy.firstName}` : null },
        { label: 'Qoldiq', value: `${fmt(info.reagent.quantity)} ${info.reagent.unit}` },
      ],
      user,
    );
    return view;
  }

  async rejectWriteoff(id: string, dto: WriteoffDecisionDto, user: AuthUser, meta: RequestMeta): Promise<WriteoffView> {
    if (!dto.note) throw new BadRequestException('Rad etish sababini yozing');
    await this.dataSource.transaction(async (manager) => {
      await this.lockedWriteoff(manager, id, user);
      await manager.getRepository(ReagentWriteoff).update(id, { status: 'REJECTED', decidedById: user.id, decidedAt: new Date(), decisionNote: dto.note });
      await this.audit.log(
        { userId: user.id, action: AuditAction.UPDATE, module: AUDIT_MODULES.LAB_CONTROL, entity: 'ReagentWriteoff', entityId: id, newValue: { status: 'REJECTED', note: dto.note }, description: 'Write-off rejected', meta },
        manager,
      );
    });
    return this.writeoff(id);
  }

  // ---------- helpers ----------

  private async writeoff(id: string): Promise<WriteoffView> {
    const w = await this.dataSource.getRepository(ReagentWriteoff).findOne({ where: { id }, relations: { reagent: true, requestedBy: true, decidedBy: true, lot: true } });
    if (!w) throw new NotFoundException('So‘rov topilmadi');
    return presentWriteoff(w);
  }

  private async lockedWriteoff(manager: EntityManager, id: string, user: AuthUser): Promise<ReagentWriteoff> {
    const w = await manager.getRepository(ReagentWriteoff).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!w) throw new NotFoundException('So‘rov topilmadi');
    if (w.status !== 'PENDING') throw new ConflictException({ code: 'WRITEOFF_DECIDED', message: 'So‘rov allaqachon ko‘rib chiqilgan' });
    if (!secondPersonOk(w.requestedById, user)) throw new ForbiddenException({ code: 'SAME_PERSON', message: 'So‘rovni boshqa xodim tasdiqlashi kerak' });
    return w;
  }

  private async lockedInventory(manager: EntityManager, id: string): Promise<ReagentInventory> {
    const inv = await manager.getRepository(ReagentInventory).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!inv) throw new NotFoundException('Inventarizatsiya topilmadi');
    return inv;
  }

  private async assertReagents(manager: EntityManager, dto: InventoryDto): Promise<void> {
    if (!dto.lines.length) throw new BadRequestException('Kamida bitta reagentni sanang');
    const ids = dto.lines.map((l) => l.reagentId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Bir reagent ikki marta kiritilgan');
    if ((await manager.getRepository(Reagent).count({ where: { id: In(ids) } })) !== ids.length) throw new BadRequestException('Reagent topilmadi');
  }

  private inventoryQuery() {
    return this.dataSource
      .getRepository(ReagentInventory)
      .createQueryBuilder('i')
      .leftJoinAndSelect('i.lines', 'l')
      .leftJoin('l.reagent', 'r')
      .addSelect(['r.id', 'r.name', 'r.unit', 'r.quantity'])
      .leftJoin('i.countedBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .leftJoin('i.confirmedBy', 'fb')
      .addSelect(['fb.id', 'fb.firstName', 'fb.lastName']);
  }
}

const presentInventory = (i: ReagentInventory): InventoryView => {
  const lines = (i.lines ?? [])
    .map((l) => ({
      reagentId: l.reagentId,
      name: l.reagent?.name ?? '',
      unit: l.reagent?.unit ?? '',
      counted: l.counted,
      systemQty: l.systemQty,
      currentQty: l.reagent?.quantity ?? 0,
      diff: l.diff ?? (i.status === 'DRAFT' ? countDiff(l.reagent?.quantity ?? 0, l.counted) : null),
      shortagePercent: i.status === 'CANCELLED' ? null : shortagePercent(l.systemQty ?? l.reagent?.quantity ?? 0, l.counted),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    id: i.id,
    status: i.status,
    note: i.note,
    countedBy: pickUserRef(i.countedBy),
    createdAt: i.createdAt,
    confirmedBy: pickUserRef(i.confirmedBy),
    confirmedAt: i.confirmedAt,
    cancelledAt: i.cancelledAt,
    lines,
    totals: { lines: lines.length, shortageLines: lines.filter((l) => (l.diff ?? 0) < 0).length, surplusLines: lines.filter((l) => (l.diff ?? 0) > 0).length },
  };
};

const presentWriteoff = (w: ReagentWriteoff): WriteoffView => ({
  id: w.id,
  reagent: { id: w.reagent!.id, name: w.reagent!.name, unit: w.reagent!.unit },
  quantity: w.quantity,
  reason: w.reason,
  note: w.note,
  status: w.status,
  requestedBy: pickUserRef(w.requestedBy),
  requestedAt: w.requestedAt,
  decidedBy: pickUserRef(w.decidedBy),
  decidedAt: w.decidedAt,
  decisionNote: w.decisionNote,
  lot: w.lot ? { id: w.lot.id, lotNumber: w.lot.lotNumber, expiresOn: w.lot.expiresOn } : null,
});

/** Validates one norm line and turns a culture medium (liters × g/L) into the per-test amount in the reagent's unit. */
export const resolveNorm = (
  item: { reagentId: string; amount?: number; mediumLiters?: number; powderGramsPerLiter?: number },
  reagent: Pick<Reagent, 'name' | 'unit'>,
): { reagentId: string; amount: number; mediumLiters: number | null; powderGramsPerLiter: number | null } => {
  const medium = item.mediumLiters !== undefined || item.powderGramsPerLiter !== undefined;
  if (!medium) {
    if (item.amount === undefined) throw new BadRequestException(`${reagent.name}: miqdorni kiriting`);
    return { reagentId: item.reagentId, amount: roundNorm(item.amount), mediumLiters: null, powderGramsPerLiter: null };
  }
  if (item.mediumLiters === undefined || item.powderGramsPerLiter === undefined) {
    throw new BadRequestException(`${reagent.name}: ozuqa muhit uchun litr va g/L ikkalasini kiriting`);
  }
  const divisor = mediumUnitDivisor(reagent.unit);
  if (!divisor) throw new BadRequestException({ code: 'MEDIUM_UNIT', message: `${reagent.name}: quruq kukun omborda g yoki kg da yuritilishi kerak (hozir: ${reagent.unit})` });
  const amount = roundNorm(mediumPerTest(item.mediumLiters, item.powderGramsPerLiter, divisor));
  if (amount <= 0) throw new BadRequestException(`${reagent.name}: me’yor juda kichik`);
  return { reagentId: item.reagentId, amount, mediumLiters: item.mediumLiters, powderGramsPerLiter: item.powderGramsPerLiter };
};
