import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { DataSource, EntityManager, In } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike } from '../../common/dto/pagination-query.dto';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { pickUserRef } from '../../common/utils/person.util';
import { dateInTz, dayRangeToUtc, formatDate, formatDateTime, isMinuteBefore } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { Cell, dataRows, headerRows, signature, titleRows } from '../lab-control/xlsx-layout';
import { LabTest } from '../lab-reports/entities/lab-test.entity';
import { LabSample } from '../lab-samples/entities/lab-sample.entity';
import { SettingsService } from '../settings/settings.service';
import { overdueDays, ReferralState, referralState } from './domain/referral';
import { CreateReferralDto, ReceiveReferralDto, ReferralQueryDto, ReferralSamplesQueryDto } from './dto/lab-referral.dto';
import { LabReferral, LabReferralTest } from './entities/lab-referral.entities';
import { ReferralUsageService, UsageLine } from './referral-usage.service';

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface ReferralSample {
  id: string;
  barcode: string;
  sampleType: string;
  /** Patient's name, or the object of a site sample. */
  source: string;
}

export interface ReferralView {
  id: string;
  number: number;
  state: ReferralState;
  /** Days past the due day, 0 when not overdue. */
  overdueDays: number;
  sample: ReferralSample;
  destination: string;
  tests: { id: string; code: string; name: string }[];
  request: string | null;
  sentAt: Date;
  sentBy: UserRef;
  dueOn: string;
  carriedBy: string | null;
  doneHere: boolean;
  receivedAt: Date | null;
  receivedBy: UserRef;
  documentNumber: string | null;
  documentDate: string | null;
  sampleReturned: boolean;
  note: string | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
}

const EXPORT_LIMIT = 5000;
const SAMPLE_LIMIT = 50;
const SOURCE_SQL = `coalesce(nullif(concat_ws(' ', p.last_name, p.first_name, p.middle_name), ''), concat_ws(', ', o.name, a.organization))`;
const SAMPLE_JOINS = `LEFT JOIN patients p ON p.id = s.patient_id LEFT JOIN lab_sample_objects o ON o.sample_id = s.id LEFT JOIN sampling_acts a ON a.id = s.sampling_act_id`;
const STATE_LABEL: Record<ReferralState, string> = { SENT: 'Yuborilgan', RECEIVED: 'Javob kelgan', CANCELLED: 'Bekor qilingan' };

/** Samples sent to another laboratory: where, what for, when the answer is due, and the document that came back. */
@Injectable()
export class LabReferralsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly usage: ReferralUsageService,
  ) {}

  async list(query: ReferralQueryDto): Promise<Paginated<ReferralView>> {
    const { rows, total } = await this.load(query, query.limit, query.skip);
    return paginated(rows, total, query.page, query.limit);
  }

  async summary(): Promise<{ sent: number; overdue: number }> {
    const [row] = await this.dataSource.query<{ sent: number; overdue: number }[]>(
      `SELECT count(*)::int AS sent, count(*) FILTER (WHERE due_on < $1::date)::int AS overdue FROM lab_referrals WHERE received_at IS NULL AND cancelled_at IS NULL`,
      [await this.today()],
    );
    return row;
  }

  /** Samples that can be sent: not rejected and not in the disposal log, newest first. */
  samples(query: ReferralSamplesQueryDto): Promise<ReferralSample[]> {
    return this.dataSource.query(
      `SELECT s.id, s.barcode, s.sample_type AS "sampleType", ${SOURCE_SQL} AS source
         FROM lab_samples s ${SAMPLE_JOINS}
        WHERE s.status <> 'REJECTED'
          AND ($1::text IS NULL OR s.barcode ILIKE $1 ESCAPE '\\' OR s.sample_type ILIKE $1 ESCAPE '\\' OR ${SOURCE_SQL} ILIKE $1 ESCAPE '\\')
          AND NOT EXISTS (SELECT 1 FROM lab_disposal_items i WHERE i.sample_id = s.id AND i.kind = 'SAMPLE' AND i.active)
        ORDER BY s.received_at DESC, s.barcode DESC LIMIT ${SAMPLE_LIMIT}`,
      [query.search ? `%${escapeLike(query.search)}%` : null],
    );
  }

  /** Laboratories written before and the indicators of the catalog. */
  async options(): Promise<{ destinations: string[]; tests: { id: string; code: string; name: string }[] }> {
    const [destinations, tests] = await Promise.all([
      this.dataSource.query<{ destination: string }[]>(`SELECT destination FROM lab_referrals WHERE cancelled_at IS NULL GROUP BY 1 ORDER BY max(sent_at) DESC LIMIT 20`),
      this.dataSource.getRepository(LabTest).find({ where: { isActive: true }, select: { id: true, code: true, name: true }, order: { name: 'ASC' } }),
    ]);
    return { destinations: destinations.map((d) => d.destination), tests: tests.map(({ id, code, name }) => ({ id, code, name })) };
  }

  async create(dto: CreateReferralDto, user: AuthUser, meta: RequestMeta): Promise<ReferralView[]> {
    if (!dto.testIds.length && !dto.request) throw new BadRequestException('Write what the other laboratory is asked for');
    const tz = await this.settings.getTimezone();
    const sentAt = new Date(dto.sentAt);
    if (sentAt.getTime() > Date.now() + 60_000) throw new BadRequestException('The date is in the future');
    if (dto.dueOn < dateInTz(tz, sentAt)) throw new BadRequestException('The due day is before the day of sending');
    let changed: UsageLine[] = [];
    const ids = await this.dataSource.transaction(async (manager) => {
      if ((await manager.getRepository(LabTest).count({ where: { id: In(dto.testIds) } })) !== dto.testIds.length) throw new BadRequestException('Test not found');
      await this.checkSamples(manager, dto, sentAt);
      const before = await this.usage.lines(manager, dto.sampleIds);
      const created: string[] = [];
      for (const sampleId of dto.sampleIds) {
        const { identifiers } = await manager
          .getRepository(LabReferral)
          .insert({ sampleId, destination: dto.destination, request: dto.request ?? null, sentAt, dueOn: dto.dueOn, carriedBy: dto.carriedBy ?? null, doneHere: dto.doneHere ?? false, sentById: user.id, createdAt: new Date() });
        const referralId = identifiers[0].id as string;
        if (dto.testIds.length) await manager.getRepository(LabReferralTest).insert(dto.testIds.map((testId) => ({ referralId, testId })));
        await this.log(manager, user, meta, AuditAction.CREATE, referralId, `Sample sent to another laboratory: ${dto.destination}`, undefined, { sampleId, destination: dto.destination, testIds: dto.testIds, dueOn: dto.dueOn, doneHere: dto.doneHere ?? false });
        created.push(referralId);
      }
      changed = this.usage.changed(before, await this.usage.lines(manager, dto.sampleIds));
      return created;
    });
    await this.usage.settle(changed, `yuborildi: ${dto.destination}`, user, meta);
    return this.views(ids);
  }

  /** The answer came. Can be repeated to correct the document until a result that names it is approved. */
  async receive(id: string, dto: ReceiveReferralDto, user: AuthUser, meta: RequestMeta): Promise<ReferralView> {
    const receivedAt = new Date(dto.receivedAt);
    if (receivedAt.getTime() > Date.now() + 60_000) throw new BadRequestException('The date is in the future');
    await this.dataSource.transaction(async (manager) => {
      const referral = await this.lock(manager, id);
      if (referral.cancelledAt) throw new ConflictException({ message: 'The entry is already cancelled', code: 'REFERRAL_STATE' });
      if (isMinuteBefore(receivedAt, referral.sentAt)) throw new BadRequestException('The answer cannot come before the sample was sent');
      if (referral.receivedAt) await this.assertNotApproved(manager, referral);
      const next = { receivedAt, documentNumber: dto.documentNumber ?? null, documentDate: dto.documentDate ?? null, sampleReturned: dto.sampleReturned ?? false, note: dto.note ?? null };
      await manager.getRepository(LabReferral).update(id, { ...next, receivedById: user.id });
      const { documentNumber, documentDate, receivedAt: before } = referral;
      await this.log(manager, user, meta, AuditAction.UPDATE, id, `Answer of another laboratory received: № ${referral.number}`, { receivedAt: before, documentNumber, documentDate }, { ...dto });
    });
    return this.one(id);
  }

  async postpone(id: string, dueOn: string, user: AuthUser, meta: RequestMeta): Promise<ReferralView> {
    const tz = await this.settings.getTimezone();
    await this.dataSource.transaction(async (manager) => {
      const referral = await this.lockSent(manager, id);
      if (dueOn < dateInTz(tz, referral.sentAt)) throw new BadRequestException('The due day is before the day of sending');
      await manager.getRepository(LabReferral).update(id, { dueOn });
      await this.log(manager, user, meta, AuditAction.UPDATE, id, `Due day changed: № ${referral.number}`, { dueOn: referral.dueOn }, { dueOn });
    });
    return this.one(id);
  }

  async cancel(id: string, reason: string, user: AuthUser, meta: RequestMeta): Promise<ReferralView> {
    const { changed, destination } = await this.dataSource.transaction(async (manager) => {
      const referral = await this.lockSent(manager, id);
      const before = await this.usage.lines(manager, [referral.sampleId]);
      await manager.getRepository(LabReferral).update(id, { cancelledAt: new Date(), cancelReason: reason });
      await this.log(manager, user, meta, AuditAction.CANCEL, id, `Sending cancelled: № ${referral.number}`, undefined, { reason });
      return { changed: this.usage.changed(before, await this.usage.lines(manager, [referral.sampleId])), destination: referral.destination };
    });
    await this.usage.settle(changed, `yuborish bekor qilindi: ${destination}`, user, meta);
    return this.one(id);
  }

  async exportXlsx(query: ReferralQueryDto, user: AuthUser, meta: RequestMeta): Promise<{ name: string; data: Buffer }> {
    const s = await this.settings.getAll();
    const { rows, total } = await this.load(query, EXPORT_LIMIT, 0);
    if (total > EXPORT_LIMIT) throw new BadRequestException({ message: 'Too many rows: choose a shorter period', code: 'PERIOD_TOO_LONG' });
    const today = dateInTz(s.timezone);
    const who = (u: UserRef) => (u ? `${u.lastName} ${u.firstName}` : '');
    const dot = (day: string) => day.split('-').reverse().join('.');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Yuborilgan namunalar');
    ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    const head = [
      { h: '№', w: 6 },
      { h: 'Namuna', w: 22 },
      { h: 'Bemor yoki obyekt', w: 32 },
      { h: 'Qayerga', w: 30 },
      { h: 'Nima so‘ralgan', w: 36 },
      { h: 'Yuborilgan, kim yubordi', w: 26 },
      { h: 'Muddat', w: 12 },
      { h: 'Javob keldi, kim qabul qildi', w: 26 },
      { h: 'Hujjat', w: 20 },
      { h: 'Holati', w: 24 },
    ];
    const title = query.state === 'OVERDUE' ? 'Boshqa laboratoriyadan javobi kechikkan namunalar' : 'Boshqa laboratoriyaga yuborilgan namunalar';
    let row = titleRows(ws, head.length, s, title, query.dateFrom || query.dateTo ? `${query.dateFrom ?? '…'} — ${query.dateTo ?? today}` : null, Number((query.dateTo ?? today).slice(0, 4)));
    row = headerRows(ws, row, head);
    const first = row;
    row = dataRows(
      ws,
      row,
      rows.map((r): Cell[] => [
        r.number,
        `${r.sample.barcode}\n${r.sample.sampleType}`,
        r.sample.source,
        r.destination,
        [r.tests.map((t) => t.name).join(', '), r.request].filter(Boolean).join('\n'),
        [formatDateTime(r.sentAt, s.timezone), who(r.sentBy), r.carriedBy].filter(Boolean).join('\n'),
        dot(r.dueOn),
        r.receivedAt ? `${formatDateTime(r.receivedAt, s.timezone)}\n${who(r.receivedBy)}` : '',
        [r.documentNumber && `№ ${r.documentNumber}`, r.documentDate && dot(r.documentDate)].filter(Boolean).join(', '),
        [r.overdueDays ? `Kechikmoqda: ${r.overdueDays} kun` : STATE_LABEL[r.state], r.cancelReason, r.note].filter(Boolean).join('\n'),
      ]),
    );
    for (let i = first; i < row; i++) ws.getRow(i).alignment = { vertical: 'top', wrapText: true };
    signature(ws, row, null);
    await this.log(this.dataSource.manager, user, meta, AuditAction.EXPORT, null, `Samples sent out exported: ${rows.length}`, undefined, { state: query.state ?? null, dateFrom: query.dateFrom ?? null, dateTo: query.dateTo ?? null, rows: rows.length });
    return { name: `yuborilgan-namunalar-${formatDate(new Date(), s.timezone)}.xlsx`, data: Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer) };
  }

  // ---- helpers ----

  private async checkSamples(manager: EntityManager, dto: CreateReferralDto, sentAt: Date): Promise<void> {
    const samples = await manager.getRepository(LabSample).createQueryBuilder('s').setLock('pessimistic_write').where('s.id = ANY(:ids)', { ids: dto.sampleIds }).orderBy('s.id').getMany();
    if (samples.length !== dto.sampleIds.length) throw new BadRequestException('Sample not found');
    if (samples.some((s) => s.status === 'REJECTED')) throw new ConflictException({ message: 'A rejected sample cannot be sent', code: 'SAMPLE_STATUS' });
    if (samples.some((s) => isMinuteBefore(sentAt, s.receivedAt))) throw new BadRequestException('The sample was received after this time');
    const [disposed] = await manager.query<unknown[]>(`SELECT 1 FROM lab_disposal_items WHERE sample_id = ANY($1::uuid[]) AND kind = 'SAMPLE' AND active LIMIT 1`, [dto.sampleIds]);
    if (disposed) throw new ConflictException({ message: 'The sample is in the disposal log', code: 'SAMPLE_DISPOSED' });
    const [waiting] = await manager.query<unknown[]>(
      `SELECT 1 FROM lab_referrals f JOIN lab_referral_tests t ON t.referral_id = f.id
        WHERE f.sample_id = ANY($1::uuid[]) AND t.test_id = ANY($2::uuid[]) AND f.received_at IS NULL AND f.cancelled_at IS NULL LIMIT 1`,
      [dto.sampleIds, dto.testIds],
    );
    if (waiting) throw new ConflictException({ message: 'This sample is already sent for the same test', code: 'ALREADY_SENT' });
  }

  /** An approved result prints the document as it was. */
  private async assertNotApproved(manager: EntityManager, { id, sampleId, receivedAt }: LabReferral): Promise<void> {
    const [used] = await manager.query<unknown[]>(
      `SELECT 1 FROM lab_referral_tests t JOIN lab_samples s ON s.id = $2
        WHERE t.referral_id = $1
          AND (EXISTS (SELECT 1 FROM lab_reports r JOIN lab_report_values v ON v.report_id = r.id
                        WHERE r.queue_ticket_id = s.queue_ticket_id AND r.patient_id = s.patient_id AND v.test_id = t.test_id AND r.status = 'APPROVED' AND r.approved_at >= $3)
            OR EXISTS (SELECT 1 FROM test_protocols p JOIN test_protocol_values v ON v.protocol_id = p.id
                        WHERE p.sample_id = s.id AND v.test_id = t.test_id AND p.status = 'APPROVED' AND p.approved_at >= $3)) LIMIT 1`,
      [id, sampleId, receivedAt],
    );
    if (used) throw new ConflictException({ message: 'The result with this document is already approved', code: 'RESULT_APPROVED' });
  }

  private async load(query: ReferralQueryDto, limit: number, skip: number): Promise<{ rows: ReferralView[]; total: number }> {
    const range = dayRangeToUtc(await this.settings.getTimezone(), query.dateFrom, query.dateTo);
    const rows = await this.dataSource.query<{ id: string; total: number }[]>(
      `SELECT f.id, count(*) OVER ()::int AS total
         FROM lab_referrals f JOIN lab_samples s ON s.id = f.sample_id ${SAMPLE_JOINS}
        WHERE ($1::timestamptz IS NULL OR f.sent_at >= $1) AND ($2::timestamptz IS NULL OR f.sent_at < $2)
          AND ($3::text IS NULL
               OR ($3 = 'CANCELLED' AND f.cancelled_at IS NOT NULL)
               OR ($3 = 'RECEIVED' AND f.received_at IS NOT NULL)
               OR ($3 IN ('SENT', 'OVERDUE') AND f.received_at IS NULL AND f.cancelled_at IS NULL AND ($3 = 'SENT' OR f.due_on < $5::date)))
          AND ($4::text IS NULL OR s.barcode ILIKE $4 ESCAPE '\\' OR f.destination ILIKE $4 ESCAPE '\\' OR f.document_number ILIKE $4 ESCAPE '\\' OR ${SOURCE_SQL} ILIKE $4 ESCAPE '\\')
        ORDER BY (f.received_at IS NULL AND f.cancelled_at IS NULL) DESC, CASE WHEN f.received_at IS NULL AND f.cancelled_at IS NULL THEN f.due_on END, f.sent_at DESC, f.number DESC
        LIMIT $6 OFFSET $7`,
      [range.from ?? null, range.to ?? null, query.state ?? null, query.search ? `%${escapeLike(query.search)}%` : null, await this.today(), limit, skip],
    );
    return { rows: await this.views(rows.map((r) => r.id)), total: rows[0]?.total ?? 0 };
  }

  private async one(id: string): Promise<ReferralView> {
    return (await this.views([id]))[0];
  }

  private async views(ids: string[]): Promise<ReferralView[]> {
    if (!ids.length) return [];
    const today = await this.today();
    const rows = await this.dataSource.getRepository(LabReferral).find({ where: { id: In(ids) }, relations: { sentBy: true, receivedBy: true, tests: { test: true } } });
    const samples = await this.dataSource.query<ReferralSample[]>(
      `SELECT s.id, s.barcode, s.sample_type AS "sampleType", ${SOURCE_SQL} AS source FROM lab_samples s ${SAMPLE_JOINS} WHERE s.id = ANY($1::uuid[])`,
      [rows.map((r) => r.sampleId)],
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => {
      const r = byId.get(id)!;
      return {
        id,
        number: r.number,
        state: referralState(r),
        overdueDays: overdueDays(r, today),
        sample: samples.find((s) => s.id === r.sampleId)!,
        destination: r.destination,
        tests: r.tests!.map(({ test }) => ({ id: test!.id, code: test!.code, name: test!.name })).sort((a, b) => a.name.localeCompare(b.name)),
        request: r.request,
        sentAt: r.sentAt,
        sentBy: pickUserRef(r.sentBy),
        dueOn: r.dueOn,
        carriedBy: r.carriedBy,
        doneHere: r.doneHere,
        receivedAt: r.receivedAt,
        receivedBy: pickUserRef(r.receivedBy),
        documentNumber: r.documentNumber,
        documentDate: r.documentDate,
        sampleReturned: r.sampleReturned,
        note: r.note,
        cancelledAt: r.cancelledAt,
        cancelReason: r.cancelReason,
      };
    });
  }

  private async lock(manager: EntityManager, id: string): Promise<LabReferral> {
    const referral = await manager.getRepository(LabReferral).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!referral) throw new NotFoundException('Entry of a sent sample not found');
    return referral;
  }

  private async lockSent(manager: EntityManager, id: string): Promise<LabReferral> {
    const referral = await this.lock(manager, id);
    if (referralState(referral) !== 'SENT') throw new ConflictException({ message: 'The answer has come or the entry is cancelled', code: 'REFERRAL_STATE' });
    return referral;
  }

  private async today(): Promise<string> {
    return dateInTz(await this.settings.getTimezone());
  }

  private log(manager: EntityManager, user: AuthUser, meta: RequestMeta, action: AuditAction, entityId: string | null, description: string, oldValue?: Record<string, unknown>, newValue?: Record<string, unknown>): Promise<void> {
    return this.audit.log({ userId: user.id, action, module: AUDIT_MODULES.LAB_SAMPLES, entity: 'LabReferral', entityId, oldValue, newValue, description, meta }, manager);
  }
}
