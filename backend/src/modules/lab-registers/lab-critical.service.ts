import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import ExcelJS from 'exceljs';
import { DataSource, EntityManager } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike } from '../../common/dto/pagination-query.dto';
import { hasAnyPermission } from '../../common/permissions/effective-permissions';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AppConfig } from '../../config/configuration';
import { fullName, pickUserRef } from '../../common/utils/person.util';
import { dateInTz, dayRangeToUtc, formatDate, formatDateTime } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { ControlAlertsService } from '../control-alerts/control-alerts.service';
import { Cell, dataRows, headerRows, signature, titleRows } from '../lab-control/xlsx-layout';
import { RealtimeService } from '../realtime/realtime.service';
import { SettingsService } from '../settings/settings.service';
import { CriticalItem, criticalState, CriticalState, criticalText, hasNewCritical } from './domain/critical';
import { AcknowledgeDto, CriticalQueryDto, InformedDto } from './dto/lab-registers.dto';
import { CriticalEventKind, LabCriticalAlert, LabCriticalEvent } from './entities/lab-critical.entity';
import { LabCriticalEvents } from './lab-critical.events';
import { EXPORT_LIMIT } from './lab-findings.service';

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface CriticalAlertView {
  id: string;
  branchId: string;
  state: CriticalState;
  title: string;
  items: CriticalItem[];
  labReportId: string | null;
  patient: { id: string; patientCode: string; firstName: string; lastName: string; middleName: string | null; birthDate: string | null; phone: string | null };
  raisedAt: Date;
  changedAt: Date;
  enteredBy: UserRef;
  events: { id: string; kind: CriticalEventKind; recipient: string | null; channel: string | null; note: string | null; happenedAt: Date; createdBy: UserRef }[];
  withdrawnAt: Date | null;
  withdrawReason: string | null;
}

/** Set when people have to be told after the commit. */
export interface CriticalChange {
  alertId: string;
  raised: boolean;
}

const STATE_SQL = `CASE WHEN a.withdrawn_at IS NOT NULL THEN 'WITHDRAWN'
  WHEN EXISTS (SELECT 1 FROM lab_critical_events e WHERE e.alert_id = a.id AND e.kind = 'ACKNOWLEDGED' AND e.created_at >= a.changed_at) THEN 'ACKNOWLEDGED' ELSE 'OPEN' END`;

const STATE_LABEL: Record<CriticalState, string> = { OPEN: 'Qabul qilinmagan', ACKNOWLEDGED: 'Qabul qilingan', WITHDRAWN: 'Bekor qilingan' };

/** Laboratory staff see every alert; a doctor only those of their own queue. */
export const seesAll = (user: AuthUser): boolean => hasAnyPermission(user, ['LAB_CRITICAL_ACKNOWLEDGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE']);

/**
 * Critical results: raised the moment a value beyond the laboratory's own critical limit is saved, told to the
 * responsible people in the app and the staff Telegram chat, and open until one of them acknowledges it.
 */
@Injectable()
export class LabCriticalService {
  private readonly logger = new Logger(LabCriticalService.name);

  private readonly appUrl: string;

  constructor(
    config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly realtime: RealtimeService,
    private readonly telegram: ControlAlertsService,
    private readonly events: LabCriticalEvents,
  ) {
    this.appUrl = config.getOrThrow<AppConfig>('app').publicAppUrl.replace(/\/+$/, '');
  }

  /** Inside the transaction that saves the values (the report row is locked there). */
  async sync(manager: EntityManager, report: { id: string; patientId: string; title: string }, items: CriticalItem[], user: AuthUser, meta: RequestMeta): Promise<CriticalChange | null> {
    const repo = manager.getRepository(LabCriticalAlert);
    const old = await repo.findOne({ where: { labReportId: report.id }, lock: { mode: 'pessimistic_write' } });
    const now = new Date();
    if (!items.length) return old && !old.withdrawnAt ? this.withdraw(manager, report.id, 'Qiymat tuzatildi', user, meta) : null;
    if (!old) {
      const { identifiers } = await repo.insert({ labReportId: report.id, patientId: report.patientId, title: report.title, items, raisedAt: now, changedAt: now, enteredById: user.id });
      const alertId = identifiers[0].id as string;
      await this.log(manager, user, meta, AuditAction.CREATE, alertId, `Critical result: ${report.title}`, undefined, { items });
      return { alertId, raised: true };
    }
    const raised = old.withdrawnAt !== null || hasNewCritical(old.items, items);
    if (!raised && old.items.length === items.length) return null;
    await repo.update(old.id, { title: report.title, items, withdrawnAt: null, withdrawReason: null, ...(raised ? { changedAt: now, enteredById: user.id } : {}) });
    await this.log(manager, user, meta, AuditAction.UPDATE, old.id, `Critical result changed: ${report.title}`, { items: old.items }, { items });
    return { alertId: old.id, raised };
  }

  /** The value was corrected, or the draft was deleted. */
  async withdraw(manager: EntityManager, labReportId: string, reason: string, user: AuthUser, meta: RequestMeta): Promise<CriticalChange | null> {
    const repo = manager.getRepository(LabCriticalAlert);
    const alert = await repo.findOne({ where: { labReportId } });
    if (!alert || alert.withdrawnAt) return null;
    await repo.update(alert.id, { withdrawnAt: new Date(), withdrawReason: reason });
    await this.log(manager, user, meta, AuditAction.UPDATE, alert.id, `Critical result withdrawn: ${alert.title}`, { items: alert.items }, { reason });
    return { alertId: alert.id, raised: false };
  }

  /** After the commit; never fails the change itself. */
  announce(change: CriticalChange | null): void {
    if (change) void this.tell(change).catch((err: Error) => this.logger.warn(`Critical alert ${change.alertId} not announced: ${err.message}`));
  }

  private async tell({ alertId, raised }: CriticalChange): Promise<void> {
    const alert = await this.dataSource.getRepository(LabCriticalAlert).findOne({ where: { id: alertId }, relations: { patient: true, labReport: { queueTicket: true } } });
    if (!alert) return;
    this.realtime.labCritical({ id: alertId, raised }, alert.labReport?.queueTicket?.doctorId ?? null);
    if (!raised || !(await this.settings.getAll()).criticalResultTelegram) return;
    // the chat is outside the clinic's system: no name, test or value, only where to look
    const reference = alert.labReport?.queueTicket?.ticketNumber ?? alert.patient?.patientCode ?? '—';
    this.events.emitRaised({ branchId: alert.branchId, doctorId: alert.labReport?.queueTicket?.doctorId ?? null, reference });
    const facts = [
      { label: 'Raqami', value: reference },
      { label: 'Ochish', value: `${this.appUrl}/admin/laboratory?tab=critical` },
    ];
    if (await this.telegram.send('CRITICAL_RESULT', facts, null, true)) await this.addEvent(this.dataSource.manager, alertId, { kind: 'TELEGRAM' }, null);
  }

  async openCount(user: AuthUser): Promise<{ count: number }> {
    const [row] = await this.dataSource.query<{ count: number }[]>(
      `SELECT count(*)::int AS count FROM lab_critical_alerts a LEFT JOIN lab_reports r ON r.id = a.lab_report_id LEFT JOIN queue_tickets t ON t.id = r.queue_ticket_id
        WHERE ($1::boolean OR t.doctor_id = $2::uuid) AND ${STATE_SQL} = 'OPEN'`,
      [seesAll(user), user.doctorId],
    );
    return row;
  }

  async findAll(query: CriticalQueryDto, user: AuthUser): Promise<Paginated<CriticalAlertView>> {
    const { rows, total } = await this.load(query, user, query.limit, query.skip);
    return paginated(rows, total, query.page, query.limit);
  }

  /** The alert of a report, for its editor. */
  async ofReports(reportIds: string[], manager: EntityManager): Promise<Map<string, CriticalAlertView>> {
    const alerts = reportIds.length ? await manager.getRepository(LabCriticalAlert).createQueryBuilder('a').select(['a.id']).where('a.labReportId = ANY(:reportIds)', { reportIds }).getMany() : [];
    return new Map((await this.views(alerts.map((a) => a.id), manager)).map((v) => [v.labReportId!, v]));
  }

  async inform(id: string, dto: InformedDto, user: AuthUser, meta: RequestMeta): Promise<CriticalAlertView> {
    const happenedAt = new Date(dto.notifiedAt);
    if (happenedAt.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('The time is in the future');
    await this.dataSource.transaction(async (manager) => {
      const alert = await this.lock(manager, id, user);
      const { recipient, channel, note } = dto;
      await this.addEvent(manager, id, { kind: 'INFORMED', recipient, channel, note, happenedAt }, user.id);
      await this.log(manager, user, meta, AuditAction.UPDATE, id, `Person informed about a critical result: ${alert.title}`, undefined, { ...dto });
    });
    return this.changed(id);
  }

  async acknowledge(id: string, dto: AcknowledgeDto, user: AuthUser, meta: RequestMeta): Promise<CriticalAlertView> {
    await this.dataSource.transaction(async (manager) => {
      const alert = await this.lock(manager, id, user);
      if (alert.withdrawnAt) throw new ConflictException({ message: 'The critical result is withdrawn', code: 'CRITICAL_WITHDRAWN' });
      if (!user.isSuperAdmin && alert.enteredById === user.id) {
        throw new ForbiddenException({ message: 'The person who entered the value cannot acknowledge it', code: 'SAME_PERSON' });
      }
      await this.addEvent(manager, id, { kind: 'ACKNOWLEDGED', note: dto.note ?? null }, user.id);
      await this.log(manager, user, meta, AuditAction.UPDATE, id, `Critical result acknowledged: ${alert.title}`, undefined, { note: dto.note ?? null });
    });
    return this.changed(id);
  }

  async exportXlsx(query: CriticalQueryDto, user: AuthUser, meta: RequestMeta): Promise<{ name: string; data: Buffer }> {
    const s = await this.settings.getAll();
    const { rows, total } = await this.load(query, user, EXPORT_LIMIT, 0);
    if (total > EXPORT_LIMIT) throw new BadRequestException({ message: 'Too many rows: choose a shorter period', code: 'PERIOD_TOO_LONG' });
    const today = dateInTz(s.timezone);
    const at = (d: Date) => formatDateTime(d, s.timezone);
    const who = (u: UserRef) => (u ? `${u.lastName} ${u.firstName}` : '');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Kritik natijalar');
    ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    const head = [
      { h: '№', w: 5 },
      { h: 'Vaqt', w: 17 },
      { h: 'Bemor', w: 34 },
      { h: 'Kritik qiymatlar', w: 42 },
      { h: 'Kiritdi', w: 24 },
      { h: 'Kimga, qachon xabar berildi, kim xabar berdi', w: 50 },
      { h: 'Qabul qildi', w: 34 },
      { h: 'Holati', w: 20 },
    ];
    let row = titleRows(ws, head.length, s, 'Kritik natijalar', query.dateFrom || query.dateTo ? `${query.dateFrom ?? '…'} — ${query.dateTo ?? today}` : null, Number((query.dateTo ?? today).slice(0, 4)));
    row = headerRows(ws, row, head);
    const cells = rows.map((a, i): Cell[] => [
      i + 1,
      at(a.raisedAt),
      `${fullName(a.patient)} (${a.patient.patientCode})`,
      a.items.map(criticalText).join('; '),
      who(a.enteredBy),
      a.events
        .filter((e) => e.kind !== 'ACKNOWLEDGED')
        .map((e) => (e.kind === 'TELEGRAM' ? `Telegram guruhi, ${at(e.happenedAt)}` : [e.recipient, at(e.happenedAt), e.channel, who(e.createdBy)].filter(Boolean).join(', ')))
        .join('; '),
      a.events
        .filter((e) => e.kind === 'ACKNOWLEDGED')
        .map((e) => [who(e.createdBy), at(e.happenedAt), e.note].filter(Boolean).join(', '))
        .join('; '),
      STATE_LABEL[a.state] + (a.withdrawReason ? `: ${a.withdrawReason}` : ''),
    ]);
    const first = row;
    row = dataRows(ws, row, cells);
    for (let r = first; r < row; r++) ws.getRow(r).alignment = { vertical: 'top', wrapText: true };
    signature(ws, row, null);
    await this.log(this.dataSource.manager, user, meta, AuditAction.EXPORT, null, `Critical results exported: ${rows.length}`, undefined, { state: query.state ?? null, dateFrom: query.dateFrom ?? null, dateTo: query.dateTo ?? null, rows: rows.length });
    return { name: `kritik-natijalar-${formatDate(new Date(), s.timezone)}.xlsx`, data: Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer) };
  }

  private async load(query: CriticalQueryDto, user: AuthUser, limit: number, skip: number): Promise<{ rows: CriticalAlertView[]; total: number }> {
    const range = dayRangeToUtc(await this.settings.getTimezone(), query.dateFrom, query.dateTo);
    const rows = await this.dataSource.query<{ id: string; total: number }[]>(
      `SELECT a.id, count(*) OVER ()::int AS total
         FROM lab_critical_alerts a
         JOIN patients p ON p.id = a.patient_id
         LEFT JOIN lab_reports r ON r.id = a.lab_report_id
         LEFT JOIN queue_tickets t ON t.id = r.queue_ticket_id
        WHERE ($1::timestamptz IS NULL OR a.raised_at >= $1) AND ($2::timestamptz IS NULL OR a.raised_at < $2)
          AND ($3::text IS NULL OR ${STATE_SQL} = $3)
          AND ($4::text IS NULL OR concat_ws(' ', p.last_name, p.first_name, p.middle_name) ILIKE $4 ESCAPE '\\' OR p.patient_code ILIKE $4 ESCAPE '\\' OR a.title ILIKE $4 ESCAPE '\\'
               OR EXISTS (SELECT 1 FROM jsonb_array_elements(a.items) i WHERE i->>'name' ILIKE $4 ESCAPE '\\'))
          AND ($5::boolean OR t.doctor_id = $6::uuid)
        ORDER BY a.changed_at DESC, a.id LIMIT $7 OFFSET $8`,
      [range.from ?? null, range.to ?? null, query.state ?? null, query.search ? `%${escapeLike(query.search)}%` : null, seesAll(user), user.doctorId, limit, skip],
    );
    return { rows: await this.views(rows.map((r) => r.id)), total: rows[0]?.total ?? 0 };
  }

  private async views(ids: string[], manager: EntityManager = this.dataSource.manager): Promise<CriticalAlertView[]> {
    if (!ids.length) return [];
    const alerts = await manager.getRepository(LabCriticalAlert).createQueryBuilder('a').innerJoinAndSelect('a.patient', 'p').leftJoinAndSelect('a.enteredBy', 'u').where('a.id = ANY(:ids)', { ids }).getMany();
    const events = await manager
      .getRepository(LabCriticalEvent)
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.createdBy', 'u')
      .where('e.alertId = ANY(:ids)', { ids })
      .orderBy('e.createdAt')
      .addOrderBy('e.id')
      .getMany();
    const byId = new Map(alerts.map((a) => [a.id, a]));
    return ids.map((id) => {
      const a = byId.get(id)!;
      const p = a.patient!;
      const own = events.filter((e) => e.alertId === id);
      return {
        id,
        state: criticalState(a, own.filter((e) => e.kind === 'ACKNOWLEDGED').map((e) => e.createdAt)),
        title: a.title,
        items: a.items,
        branchId: a.branchId,
        labReportId: a.labReportId,
        patient: { id: p.id, patientCode: p.patientCode, firstName: p.firstName, lastName: p.lastName, middleName: p.middleName, birthDate: p.birthDate, phone: p.phone },
        raisedAt: a.raisedAt,
        changedAt: a.changedAt,
        enteredBy: pickUserRef(a.enteredBy),
        events: own.map((e) => ({ id: e.id, kind: e.kind, recipient: e.recipient, channel: e.channel, note: e.note, happenedAt: e.happenedAt, createdBy: pickUserRef(e.createdBy) })),
        withdrawnAt: a.withdrawnAt,
        withdrawReason: a.withdrawReason,
      };
    });
  }

  private async changed(id: string): Promise<CriticalAlertView> {
    const [view] = await this.views([id]);
    const alert = await this.dataSource.getRepository(LabCriticalAlert).findOne({ where: { id }, relations: { labReport: { queueTicket: true } } });
    this.realtime.labCritical({ id, raised: false }, alert?.labReport?.queueTicket?.doctorId ?? null);
    return view;
  }

  private async lock(manager: EntityManager, id: string, user: AuthUser): Promise<LabCriticalAlert> {
    const alert = await manager.getRepository(LabCriticalAlert).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!alert) throw new NotFoundException('Critical result not found');
    if (!seesAll(user)) {
      const own = await manager.query<unknown[]>(`SELECT 1 FROM lab_reports r JOIN queue_tickets t ON t.id = r.queue_ticket_id WHERE r.id = $1 AND t.doctor_id = $2`, [alert.labReportId, user.doctorId]);
      if (!own.length) throw new NotFoundException('Critical result not found');
    }
    return alert;
  }

  private async addEvent(manager: EntityManager, alertId: string, event: Partial<LabCriticalEvent> & { kind: CriticalEventKind }, userId: string | null): Promise<void> {
    const now = new Date();
    await manager.getRepository(LabCriticalEvent).insert({ happenedAt: now, ...event, alertId, createdById: userId, createdAt: now });
  }

  private log(manager: EntityManager, user: AuthUser, meta: RequestMeta, action: AuditAction, entityId: string | null, description: string, oldValue?: Record<string, unknown>, newValue?: Record<string, unknown>): Promise<void> {
    return this.audit.log({ userId: user.id, action, module: AUDIT_MODULES.LAB_REGISTERS, entity: 'LabCriticalAlert', entityId, oldValue, newValue, description, meta }, manager);
  }
}
