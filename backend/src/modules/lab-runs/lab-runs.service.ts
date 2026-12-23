import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { DataSource, EntityManager, In } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike } from '../../common/dto/pagination-query.dto';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { fullName, pickUserRef } from '../../common/utils/person.util';
import { dateInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { Equipment } from '../equipment/entities/equipment.entity';
import { Cell, dataRows, headerRows, PRECISE_FORMAT, signature, titleRows } from '../lab-control/xlsx-layout';
import { LabReportsService } from '../lab-reports/lab-reports.service';
import { LabSample } from '../lab-samples/entities/lab-sample.entity';
import { formatActNumber } from '../sampling-acts/domain/act-rules';
import { SettingsService } from '../settings/settings.service';
import { answerFor, readRun, RunReading, WellOutcome, WellReading, wellIndex } from './domain/run-rules';
import { CreateRunDto, RunQueryDto, RunSamplesQueryDto, RunWellDto, SaveRunDto } from './dto/lab-runs.dto';
import { LabAssay, LabRun, LabRunWell, RunStatus, TransferSkip } from './entities/lab-run.entities';

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface RunSample {
  id: string;
  barcode: string;
  sampleType: string;
  receivedAt: Date;
  patient: { id: string; patientCode: string; firstName: string; lastName: string; middleName: string | null } | null;
  site: { organization: string; name: string } | null;
}

export interface RunWellView {
  position: string;
  controlCode: string | null;
  sample: RunSample | null;
  value: number | null;
  noSignal: boolean;
  internalControl: number | null;
  ratio: number | null;
  outcome: WellOutcome | null;
  answer: string | null;
  reportId: string | null;
  transferSkip: TransferSkip | null;
}

export interface RunListItem extends Pick<LabRun, 'id' | 'runNumber' | 'assayId' | 'assayName' | 'testName' | 'day' | 'kitLot' | 'status' | 'isValid'> {
  method: string;
  samples: number;
  positive: number;
}

export interface RunView
  extends Pick<LabRun, 'id' | 'runNumber' | 'assayId' | 'assayName' | 'testId' | 'testName' | 'rules' | 'day' | 'kitLot' | 'kitExpiresOn' | 'equipmentId' | 'note' | 'status' | 'isValid' | 'cutoff' | 'problems' | 'completedAt' | 'cancelledAt' | 'cancelReason'> {
  equipmentName: string | null;
  createdBy: UserRef;
  completedBy: UserRef;
  cancelledBy: UserRef;
  wells: RunWellView[];
}

const SAMPLE_SQL = `
  SELECT s.id, s.barcode, s.sample_type AS "sampleType", s.received_at AS "receivedAt",
    CASE WHEN p.id IS NOT NULL THEN json_build_object('id', p.id, 'patientCode', p.patient_code, 'firstName', p.first_name, 'lastName', p.last_name, 'middleName', p.middle_name) END AS patient,
    CASE WHEN a.id IS NOT NULL THEN json_build_object('organization', a.organization, 'name', o.name) END AS site
  FROM lab_samples s
  LEFT JOIN patients p ON p.id = s.patient_id
  LEFT JOIN sampling_acts a ON a.id = s.sampling_act_id
  LEFT JOIN lab_sample_objects o ON o.sample_id = s.id`;

const WAITING_LIMIT = 300;
const OUTCOME_LABEL: Record<WellOutcome, string> = { POSITIVE: 'Musbat', NEGATIVE: 'Manfiy', GREY: 'Shubhali', INVALID: 'Yaroqsiz, qayta qo‘yiladi' };
const SKIP_LABEL: Record<TransferSkip, string> = { REPEAT: 'Qayta qo‘yiladi', SITE: 'Bayonnomaga qo‘lda kiritiladi', HAS_VALUE: 'Natijada boshqa qiymat bor', REPORT_CLOSED: 'Natija yuborilgan yoki tasdiqlangan' };

const reading = (w: LabRunWell): WellReading => ({
  position: w.position,
  kind: w.sampleId ? 'SAMPLE' : 'CONTROL',
  controlCode: w.controlCode,
  value: w.value,
  noSignal: w.noSignal,
  internalControl: w.internalControl,
});

/** ELISA and PCR runs: the plate, its controls and cut-off, and the answers handed over to the patients' results. */
@Injectable()
export class LabRunsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly reports: LabReportsService,
  ) {}

  async findAll(query: RunQueryDto): Promise<Paginated<RunListItem>> {
    const qb = this.dataSource.getRepository(LabRun).createQueryBuilder('r');
    if (query.status?.length) qb.andWhere('r.status IN (:...status)', { status: query.status });
    if (query.assayId) qb.andWhere('r.assayId = :assayId', { assayId: query.assayId });
    if (query.dateFrom) qb.andWhere('r.day >= :from', { from: query.dateFrom });
    if (query.dateTo) qb.andWhere('r.day <= :to', { to: query.dateTo });
    if (query.search) {
      qb.andWhere(
        `(r.run_number ILIKE :s ESCAPE '\\' OR r.assay_name ILIKE :s ESCAPE '\\' OR r.kit_lot ILIKE :s ESCAPE '\\'
          OR EXISTS (SELECT 1 FROM lab_run_wells w JOIN lab_samples ls ON ls.id = w.sample_id WHERE w.run_id = r.id AND ls.barcode ILIKE :s ESCAPE '\\'))`,
        { s: `%${escapeLike(query.search)}%` },
      );
    }
    const [rows, total] = await qb.orderBy('r.day', query.sortOrder).addOrderBy('r.createdAt', query.sortOrder).skip(query.skip).take(query.limit).getManyAndCount();
    const counts = rows.length
      ? await this.dataSource.query<{ id: string; samples: number; positive: number }[]>(
          `SELECT run_id AS id, count(sample_id)::int AS samples, count(*) FILTER (WHERE outcome = 'POSITIVE')::int AS positive FROM lab_run_wells WHERE run_id = ANY($1::uuid[]) GROUP BY 1`,
          [rows.map((r) => r.id)],
        )
      : [];
    return paginated(
      rows.map(({ id, runNumber, assayId, assayName, testName, day, kitLot, status, isValid, rules }) => {
        const n = counts.find((c) => c.id === id);
        return { id, runNumber, assayId, assayName, testName, day, kitLot, status, isValid, method: rules.method, samples: n?.samples ?? 0, positive: n?.positive ?? 0 };
      }),
      total,
      query.page,
      query.limit,
    );
  }

  /**
   * Samples that wait for this assay: its indicator belongs to a service of the visit or stands empty in a draft result,
   * and no completed or open run has it yet. With a barcode: that sample, whatever it was ordered for.
   */
  async samples({ assayId, barcode }: RunSamplesQueryDto): Promise<RunSample[]> {
    const assay = await this.dataSource.getRepository(LabAssay).findOneBy({ id: assayId });
    if (!assay) throw new NotFoundException('Assay not found');
    if (barcode) return this.dataSource.query<RunSample[]>(`${SAMPLE_SQL} WHERE upper(s.barcode) = upper($1) AND s.status <> 'REJECTED'`, [barcode]);
    return this.dataSource.query<RunSample[]>(
      `${SAMPLE_SQL}
        WHERE s.status IN ('RECEIVED', 'IN_ANALYSIS')
          AND (EXISTS (SELECT 1 FROM queue_ticket_services q JOIN service_lab_tests l ON l.service_id = q.service_id WHERE q.ticket_id = s.queue_ticket_id AND l.test_id = $1)
            OR EXISTS (SELECT 1 FROM lab_reports r JOIN lab_report_values v ON v.report_id = r.id
                        WHERE r.status = 'DRAFT' AND r.patient_id = s.patient_id AND r.queue_ticket_id IS NOT DISTINCT FROM s.queue_ticket_id
                          AND v.test_id = $1 AND v.value_text IS NULL))
          AND NOT EXISTS (SELECT 1 FROM lab_run_wells w JOIN lab_runs x ON x.id = w.run_id
                           WHERE w.sample_id = s.id AND x.test_id = $1 AND (x.status = 'DRAFT' OR (x.status = 'COMPLETED' AND w.transfer_skip IS DISTINCT FROM 'REPEAT')))
        ORDER BY s.received_at, s.barcode LIMIT ${WAITING_LIMIT}`,
      [assay.testId],
    );
  }

  async findOne(id: string, manager: EntityManager = this.dataSource.manager): Promise<RunView> {
    const run = await manager.getRepository(LabRun).findOne({ where: { id }, relations: { equipment: true, createdBy: true, completedBy: true, cancelledBy: true, wells: true } });
    if (!run) throw new NotFoundException('Run not found');
    const wells = [...run.wells!].sort((a, b) => wellIndex(a.position) - wellIndex(b.position));
    const samples = await manager.query<RunSample[]>(`${SAMPLE_SQL} WHERE s.id = ANY($1::uuid[])`, [wells.flatMap((w) => w.sampleId ?? [])]);
    const sampleOf = new Map(samples.map((s) => [s.id, s]));
    const { assayId, assayName, runNumber, testId, testName, rules, day, kitLot, kitExpiresOn, equipmentId, note, status, isValid, cutoff, problems, completedAt, cancelledAt, cancelReason } = run;
    return {
      ...{ id, assayId, assayName, runNumber, testId, testName, rules, day, kitLot, kitExpiresOn, equipmentId, note, status, isValid, cutoff, problems, completedAt, cancelledAt, cancelReason },
      equipmentName: run.equipment ? [run.equipment.name, run.equipment.model].filter(Boolean).join(' ') : null,
      createdBy: pickUserRef(run.createdBy),
      completedBy: pickUserRef(run.completedBy),
      cancelledBy: pickUserRef(run.cancelledBy),
      wells: wells.map((w) => ({
        position: w.position,
        controlCode: w.controlCode,
        sample: w.sampleId ? sampleOf.get(w.sampleId)! : null,
        value: w.value,
        noSignal: w.noSignal,
        internalControl: w.internalControl,
        ratio: w.ratio,
        outcome: w.outcome,
        answer: answerFor(rules, w.outcome),
        reportId: w.reportId,
        transferSkip: w.transferSkip,
      })),
    };
  }

  async create({ assayId, ...dto }: CreateRunDto, user: AuthUser, meta: RequestMeta): Promise<RunView> {
    const today = dateInTz(await this.settings.getTimezone());
    const id = await this.dataSource.transaction(async (manager) => {
      const assay = await manager.getRepository(LabAssay).findOne({ where: { id: assayId, isActive: true }, relations: { test: true } });
      if (!assay) throw new BadRequestException('Assay not found');
      const year = Number(today.slice(0, 4));
      const [{ last_number: seq }] = await manager.query<{ last_number: number }[]>(
        `INSERT INTO lab_run_counters (year, last_number) VALUES ($1, 1) ON CONFLICT (year) DO UPDATE SET last_number = lab_run_counters.last_number + 1 RETURNING last_number`,
        [year],
      );
      const repo = manager.getRepository(LabRun);
      const run = await repo.save(
        repo.create({ runNumber: formatActNumber(year, Number(seq)), assayId, assayName: assay.name, testId: assay.testId, testName: assay.test!.name, rules: assay.rules, day: dto.day, status: 'DRAFT', createdById: user.id }),
      );
      await this.write(manager, run, assay, dto, today);
      await this.log(manager, user, meta, AuditAction.CREATE, run, 'started', { ...dto });
      return run.id;
    });
    return this.findOne(id);
  }

  async save(id: string, dto: SaveRunDto, user: AuthUser, meta: RequestMeta): Promise<RunView> {
    const today = dateInTz(await this.settings.getTimezone());
    await this.dataSource.transaction(async (manager) => {
      const run = await this.lock(manager, id, 'DRAFT');
      const assay = await manager.getRepository(LabAssay).findOneByOrFail({ id: run.assayId });
      await this.write(manager, run, assay, dto, today);
      await this.log(manager, user, meta, AuditAction.UPDATE, run, 'saved', { ...dto });
    });
    return this.findOne(id);
  }

  /** Closes the run. With the controls in order the answers go to the patients' draft results; otherwise nothing does. */
  async complete(id: string, user: AuthUser, meta: RequestMeta): Promise<RunView> {
    await this.dataSource.transaction(async (manager) => {
      const run = await this.lock(manager, id, 'DRAFT');
      const repo = manager.getRepository(LabRunWell);
      const wells = (await repo.find({ where: { runId: id } })).sort((a, b) => wellIndex(a.position) - wellIndex(b.position));
      const result = readRun(run.rules, wells.map(reading));
      if (!wells.some((w) => w.sampleId)) throw new BadRequestException({ message: 'The run has no samples', code: 'RUN_INCOMPLETE' });
      if (result.unread.length) throw new BadRequestException({ message: `No reading yet: ${result.unread.join(', ')}`, code: 'RUN_INCOMPLETE' });
      const isValid = !result.problems.length;
      const samples = await manager.getRepository(LabSample).find({ where: { id: In(wells.flatMap((w) => w.sampleId ?? [])) } });
      let handedOver = 0;
      for (const w of wells) {
        if (!w.sampleId) continue;
        const sample = samples.find((s) => s.id === w.sampleId)!;
        const answer = answerFor(run.rules, result.wells.get(w.position)!.outcome);
        let reportId: string | null = null;
        let transferSkip: TransferSkip | null = null;
        if (!answer || sample.status === 'REJECTED') transferSkip = 'REPEAT';
        else if (!sample.patientId) transferSkip = 'SITE';
        else {
          const taken = await this.reports.takeRunAnswer(manager, { patientId: sample.patientId, queueTicketId: sample.queueTicketId, testId: run.testId, value: answer }, user, meta);
          if ('skip' in taken) transferSkip = taken.skip;
          else {
            reportId = taken.reportId;
            handedOver++;
          }
        }
        await repo.update(w.id, { reportId, transferSkip });
      }
      await manager.getRepository(LabRun).update(id, { status: 'COMPLETED', isValid, completedAt: new Date(), completedById: user.id });
      await this.log(manager, user, meta, AuditAction.UPDATE, run, isValid ? 'completed' : 'completed, controls failed', { status: 'COMPLETED', isValid, cutoff: result.cutoff, problems: result.problems, handedOver });
    });
    return this.findOne(id);
  }

  /** The run was wrong: its answers are taken back from drafts. Refused while a result with one of them is sent or approved. */
  async cancel(id: string, reason: string, user: AuthUser, meta: RequestMeta): Promise<RunView> {
    await this.dataSource.transaction(async (manager) => {
      const run = await this.lock(manager, id, 'COMPLETED');
      const wells = await manager.getRepository(LabRunWell).find({ where: { runId: id }, relations: { sample: true } });
      const closed: string[] = [];
      for (const w of wells) {
        if (!w.reportId) continue;
        const done = await this.reports.withdrawRunAnswer(manager, { reportId: w.reportId, testId: run.testId, value: answerFor(run.rules, w.outcome)! }, user, meta);
        if (!done) closed.push(w.sample!.barcode);
      }
      if (closed.length) throw new ConflictException({ message: `Return or revoke these results first: ${closed.join(', ')}`, code: 'RUN_RESULTS_CLOSED' });
      await manager.getRepository(LabRunWell).update({ runId: id }, { reportId: null });
      await manager.getRepository(LabRun).update(id, { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: user.id, cancelReason: reason });
      await this.log(manager, user, meta, AuditAction.CANCEL, run, 'cancelled', { status: 'CANCELLED', reason });
    });
    return this.findOne(id);
  }

  async remove(id: string, user: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    await this.dataSource.transaction(async (manager) => {
      const run = await this.lock(manager, id, 'DRAFT');
      const wells = await manager.getRepository(LabRunWell).find({ where: { runId: id } });
      await manager.getRepository(LabRun).delete(id);
      await this.log(manager, user, meta, AuditAction.DELETE, run, 'draft deleted', { day: run.day, kitLot: run.kitLot, wells: wells.map(({ position, controlCode, sampleId, value }) => ({ position, controlCode, sampleId, value })) });
    });
    return { ok: true };
  }

  /** The run sheet for the laboratory's own file. */
  async exportXlsx(id: string, user: AuthUser, meta: RequestMeta): Promise<{ name: string; data: Buffer }> {
    const run = await this.findOne(id);
    const elisa = run.rules.method === 'ELISA';
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Seriya');
    ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    const head = [
      { h: 'Katak', w: 8 },
      { h: 'Namuna / nazorat', w: 18 },
      { h: 'Kimdan', w: 38 },
      { h: elisa ? 'Optik zichlik' : 'Ct', w: 12 },
      ...(elisa ? [{ h: 'OZ / chegara', w: 12 }] : [{ h: 'Ichki nazorat Ct', w: 12 }]),
      { h: 'Natija', w: 24 },
      { h: 'Izoh', w: 34 },
    ];
    const day = (iso: string) => iso.split('-').reverse().join('.');
    let row = titleRows(ws, head.length, await this.settings.getAll(), `${run.assayName}. Seriya № ${run.runNumber}`, day(run.day), Number(run.day.slice(0, 4)));
    const facts: [string, string | number | null][] = [
      ['Ko‘rsatkich', run.testName],
      ['To‘plam seriyasi', [run.kitLot, run.kitExpiresOn && `${day(run.kitExpiresOn)} gacha`].filter(Boolean).join(', ') || null],
      ['Uskuna', run.equipmentName],
      ...(elisa ? [['Chegara qiymati', run.cutoff] as [string, number | null]] : []),
      ['Nazoratlar', run.status === 'DRAFT' ? 'Seriya yakunlanmagan' : run.isValid ? 'Joyida' : 'Joyida emas, natijalar berilmaydi'],
      ['Holati', run.status === 'CANCELLED' ? `Bekor qilingan: ${run.cancelReason}` : null],
      ['Bajardi', fullName(run.completedBy ?? run.createdBy)],
      ['Izoh', run.note],
    ];
    for (const [label, value] of facts) {
      if (value === null || value === '') continue;
      ws.getCell(row, 1).value = label;
      ws.getCell(row, 1).font = { bold: true };
      ws.getCell(row, 3).value = value;
      ws.getCell(row, 3).alignment = { horizontal: 'left' };
      row++;
    }
    row = headerRows(ws, row + 1, head, null);
    const failed = new Set(run.problems.flatMap((p) => p.position ?? []));
    const cells = run.wells.map((w): Cell[] => [
      w.position,
      w.sample?.barcode ?? w.controlCode,
      w.sample ? (w.sample.patient ? `${fullName(w.sample.patient)} (${w.sample.patient.patientCode})` : `${w.sample.site?.organization}: ${w.sample.site?.name}`) : (run.rules.controls.find((c) => c.code === w.controlCode)?.name ?? null),
      w.noSignal ? 'yo‘q' : w.value,
      elisa ? w.ratio : w.internalControl,
      w.sample ? (w.answer ?? (w.outcome ? OUTCOME_LABEL[w.outcome] : null)) : failed.has(w.position) ? 'Chegaradan tashqarida' : null,
      w.transferSkip && run.status === 'COMPLETED' ? SKIP_LABEL[w.transferSkip] : null,
    ]);
    row = dataRows(ws, row, cells, { formats: { 3: PRECISE_FORMAT, 4: PRECISE_FORMAT } });
    signature(ws, row, null);
    await this.log(this.dataSource.manager, user, meta, AuditAction.EXPORT, run, 'exported', { wells: run.wells.length });
    return { name: `seriya-${run.runNumber.replace('/', '-')}.xlsx`, data: Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer) };
  }

  /** Replaces the plate and reads it with the rules the assay has now. */
  private async write(manager: EntityManager, run: LabRun, assay: LabAssay, dto: SaveRunDto, today: string): Promise<void> {
    if (dto.day > today) throw new BadRequestException('The day of the run is in the future');
    if (dto.equipmentId && !(await manager.getRepository(Equipment).existsBy({ id: dto.equipmentId }))) throw new BadRequestException('Equipment not found');
    const codes = new Set(assay.rules.controls.map((c) => c.code));
    this.checkWells(dto.wells, codes);
    const sampleIds = dto.wells.flatMap((w) => w.sampleId ?? []);
    const samples = sampleIds.length ? await manager.getRepository(LabSample).find({ where: { id: In(sampleIds) }, select: { id: true, barcode: true, status: true } }) : [];
    if (samples.length !== sampleIds.length) throw new BadRequestException('Sample not found');
    const rejected = samples.filter((s) => s.status === 'REJECTED');
    if (rejected.length) throw new BadRequestException(`Rejected samples cannot be tested: ${rejected.map((s) => s.barcode).join(', ')}`);

    const pcr = assay.rules.method === 'PCR';
    const repo = manager.getRepository(LabRunWell);
    const wells = dto.wells.map((w) =>
      repo.create({
        runId: run.id,
        position: w.position,
        controlCode: w.controlCode ?? null,
        sampleId: w.sampleId ?? null,
        value: w.value ?? null,
        noSignal: pcr && w.value == null && (w.noSignal ?? false),
        internalControl: pcr ? (w.internalControl ?? null) : null,
      }),
    );
    const result: RunReading = readRun(assay.rules, wells.map(reading));
    await repo.delete({ runId: run.id });
    if (wells.length) await repo.insert(wells.map((w) => ({ ...w, ...result.wells.get(w.position)! })));
    await manager.getRepository(LabRun).update(run.id, {
      day: dto.day,
      kitLot: dto.kitLot ?? null,
      kitExpiresOn: dto.kitExpiresOn ?? null,
      equipmentId: dto.equipmentId ?? null,
      note: dto.note ?? null,
      rules: assay.rules as object,
      cutoff: result.cutoff,
      problems: result.problems,
      updatedAt: new Date(),
    });
  }

  private checkWells(wells: RunWellDto[], codes: Set<string>): void {
    if (new Set(wells.map((w) => w.position)).size !== wells.length) throw new BadRequestException('A well is used twice');
    const samples = wells.flatMap((w) => w.sampleId ?? []);
    if (new Set(samples).size !== samples.length) throw new BadRequestException('A sample is in the run twice');
    for (const w of wells) {
      if (!w.controlCode === !w.sampleId) throw new BadRequestException(`${w.position}: choose a sample or a control`);
      if (w.controlCode && !codes.has(w.controlCode)) throw new BadRequestException(`${w.position}: unknown control ${w.controlCode}`);
    }
  }

  private async lock(manager: EntityManager, id: string, status: RunStatus): Promise<LabRun> {
    const run = await manager.getRepository(LabRun).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!run) throw new NotFoundException('Run not found');
    if (run.status !== status) throw new ConflictException({ message: `Not possible for a ${run.status} run`, code: 'RUN_STATUS' });
    return run;
  }

  private log(manager: EntityManager, user: AuthUser, meta: RequestMeta, action: AuditAction, run: Pick<LabRun, 'id' | 'runNumber' | 'assayName'>, what: string, value: Record<string, unknown>): Promise<void> {
    return this.audit.log({ userId: user.id, action, module: AUDIT_MODULES.LAB_RUNS, entity: 'LabRun', entityId: run.id, newValue: value, description: `Laboratory run ${what}: ${run.runNumber}, ${run.assayName}`, meta }, manager);
  }
}
