import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { DataSource, EntityManager } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike } from '../../common/dto/pagination-query.dto';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { fullName } from '../../common/utils/person.util';
import { dateInTz, dayRangeToUtc, formatDate, formatDateTime } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { Cell, dataRows, headerRows, signature, titleRows } from '../lab-control/xlsx-layout';
import { SettingsService } from '../settings/settings.service';
import { FindingItem, findingState, FindingState, itemsText, sameItems } from './domain/findings';
import { FindingQueryDto, NotificationDto } from './dto/lab-registers.dto';
import { LabFinding, LabFindingNotification } from './entities/lab-finding.entity';

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface FindingView {
  id: string;
  branchId: string;
  state: FindingState;
  title: string;
  items: FindingItem[];
  isPreliminary: boolean;
  foundAt: Date;
  changedAt: Date;
  patient: { id: string; patientCode: string; firstName: string; lastName: string; middleName: string | null; birthDate: string | null; phone: string | null; address: string | null } | null;
  site: { organization: string; objectName: string; address: string | null; name: string; barcode: string } | null;
  notifications: (Pick<LabFindingNotification, 'id' | 'recipient' | 'channel' | 'reference' | 'note' | 'notifiedAt' | 'createdAt'> & { createdBy: UserRef })[];
  notRequiredReason: string | null;
  notRequiredBy: UserRef;
  withdrawnAt: Date | null;
  withdrawReason: string | null;
}

/** Newest first; more would not fit a printed list, and the period can be narrowed. */
export const EXPORT_LIMIT = 5000;

const STATE_SQL = `CASE WHEN f.withdrawn_at IS NOT NULL THEN 'WITHDRAWN' WHEN f.not_required_at IS NOT NULL THEN 'NOT_REQUIRED'
  WHEN EXISTS (SELECT 1 FROM lab_finding_notifications n WHERE n.finding_id = f.id AND n.created_at >= f.changed_at) THEN 'NOTIFIED' ELSE 'OPEN' END`;

const STATE_LABEL: Record<FindingState, string> = { OPEN: 'Xabar berilmagan', NOTIFIED: 'Xabar berilgan', NOT_REQUIRED: 'Xabar shart emas', WITHDRAWN: 'Bekor qilingan' };

/**
 * Positive findings and who was told about them. The laboratory marks in its catalogs which answers and microorganisms
 * count; a site sample counts when an indicator does not meet its requirement.
 */
@Injectable()
export class LabFindingsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  /** At approval of a patient's result, preliminary or final: marks its positive values and updates the finding. */
  async recordReport(manager: EntityManager, report: { id: string; patientId: string; title: string }, isPreliminary: boolean, now: Date): Promise<void> {
    await manager.query(
      `UPDATE lab_report_values v
          SET is_positive = EXISTS (SELECT 1 FROM jsonb_array_elements_text(t.positive_answers) a WHERE lower(trim(a)) = lower(trim(v.value_text)))
         FROM lab_tests t WHERE t.id = v.test_id AND v.report_id = $1`,
      [report.id],
    );
    const items = await manager.query<FindingItem[]>(
      `SELECT kind, name, value FROM (
         SELECT 'TEST' AS kind, test_name AS name, value_text AS value, 1 AS part, sort_order AS position FROM lab_report_values WHERE report_id = $1 AND is_positive
         UNION ALL
         SELECT 'ORGANISM', i.organism_name, i.quantity, 2, i.position FROM lab_report_isolates i JOIN lab_organisms o ON o.id = i.organism_id WHERE i.report_id = $1 AND o.is_reportable
       ) x ORDER BY part, position, name`,
      [report.id],
    );
    await this.sync(manager, { labReportId: report.id }, { patientId: report.patientId, title: report.title, isPreliminary }, items, now);
  }

  /** At approval of a site sample's protocol. */
  async recordProtocol(manager: EntityManager, protocol: { id: string; sampleId: string; protocolNumber: string }, now: Date): Promise<void> {
    const items = await manager.query<FindingItem[]>(
      `SELECT 'SITE_TEST' AS kind, test_name AS name, concat_ws(' ', value, unit) AS value FROM test_protocol_values WHERE protocol_id = $1 AND conforms = false ORDER BY position`,
      [protocol.id],
    );
    await this.sync(manager, { testProtocolId: protocol.id }, { sampleId: protocol.sampleId, title: protocol.protocolNumber, isPreliminary: false }, items, now);
  }

  /** The approved result was taken back. */
  async withdraw(manager: EntityManager, key: { labReportId: string } | { testProtocolId: string }, reason: string, now = new Date()): Promise<void> {
    await manager.getRepository(LabFinding).createQueryBuilder().update().set({ withdrawnAt: now, withdrawReason: reason }).where(key).andWhere('withdrawnAt IS NULL').execute();
  }

  private async sync(
    manager: EntityManager,
    key: { labReportId: string } | { testProtocolId: string },
    subject: { patientId?: string; sampleId?: string; title: string; isPreliminary: boolean },
    items: FindingItem[],
    now: Date,
  ): Promise<void> {
    const repo = manager.getRepository(LabFinding);
    const old = await repo.findOne({ where: key, lock: { mode: 'pessimistic_write' } });
    if (!items.length) {
      if (old) await this.withdraw(manager, key, 'Keyingi natijada tasdiqlanmadi', now);
      return;
    }
    if (!old) {
      await repo.insert({ ...key, ...subject, items, foundAt: now, changedAt: now });
      return;
    }
    const changed = !sameItems(old.items, items) || old.withdrawnAt !== null;
    await repo.update(old.id, {
      title: subject.title,
      isPreliminary: subject.isPreliminary,
      items,
      withdrawnAt: null,
      withdrawReason: null,
      ...(changed ? { changedAt: now, notRequiredAt: null, notRequiredById: null, notRequiredReason: null } : {}),
    });
  }

  async findAll(query: FindingQueryDto): Promise<Paginated<FindingView>> {
    const { rows, total } = await this.load(query, query.limit, query.skip);
    return paginated(rows, total, query.page, query.limit);
  }

  async addNotification(id: string, dto: NotificationDto, user: AuthUser, meta: RequestMeta): Promise<FindingView> {
    const notifiedAt = new Date(dto.notifiedAt);
    await this.dataSource.transaction(async (manager) => {
      const finding = await this.lock(manager, id);
      if (notifiedAt.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('The time is in the future');
      const { identifiers } = await manager.getRepository(LabFindingNotification).insert({ ...dto, findingId: id, notifiedAt, createdById: user.id, createdAt: new Date() });
      await this.log(manager, user, meta, AuditAction.CREATE, id, `Notification recorded for a finding: ${finding.title}`, undefined, { notificationId: identifiers[0].id as string, ...dto });
    });
    return this.findOne(id);
  }

  /** Takes back a notification entered by mistake; the audit log keeps it. */
  async removeNotification(id: string, notificationId: string, user: AuthUser, meta: RequestMeta): Promise<FindingView> {
    await this.dataSource.transaction(async (manager) => {
      const finding = await this.lock(manager, id);
      const old = await manager.getRepository(LabFindingNotification).findOneBy({ id: notificationId, findingId: id });
      if (!old) throw new NotFoundException('Notification not found');
      await manager.getRepository(LabFindingNotification).delete(notificationId);
      const { recipient, channel, reference, note, createdById } = old;
      await this.log(manager, user, meta, AuditAction.DELETE, id, `Notification of a finding removed: ${finding.title}`, { recipient, channel, reference, note, createdById, notifiedAt: old.notifiedAt.toISOString() });
    });
    return this.findOne(id);
  }

  async setNotRequired(id: string, reason: string | null, user: AuthUser, meta: RequestMeta): Promise<FindingView> {
    await this.dataSource.transaction(async (manager) => {
      const finding = await this.lock(manager, id);
      if (finding.withdrawnAt) throw new ConflictException({ message: 'The finding is withdrawn', code: 'FINDING_WITHDRAWN' });
      await manager.getRepository(LabFinding).update(id, { notRequiredAt: reason ? new Date() : null, notRequiredById: reason ? user.id : null, notRequiredReason: reason });
      await this.log(manager, user, meta, AuditAction.UPDATE, id, `Finding ${reason ? 'needs no notification' : 'needs a notification again'}: ${finding.title}`, { notRequiredReason: finding.notRequiredReason }, { notRequiredReason: reason });
    });
    return this.findOne(id);
  }

  async exportXlsx(query: FindingQueryDto, user: AuthUser, meta: RequestMeta): Promise<{ name: string; data: Buffer }> {
    const s = await this.settings.getAll();
    const { rows, total } = await this.load(query, EXPORT_LIMIT, 0);
    if (total > EXPORT_LIMIT) throw new BadRequestException({ message: 'Too many rows: choose a shorter period', code: 'PERIOD_TOO_LONG' });
    const today = dateInTz(s.timezone);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Topilmalar');
    ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    const head = [
      { h: '№', w: 5 },
      { h: 'Aniqlangan vaqt', w: 17 },
      { h: 'Kimda / nimada', w: 34 },
      { h: 'Tug‘ilgan sana', w: 13 },
      { h: 'Manzil', w: 30 },
      { h: 'Topilma', w: 42 },
      { h: 'Holati', w: 18 },
      { h: 'Xabar: kimga, qachon, raqami', w: 46 },
    ];
    let row = titleRows(ws, head.length, s, 'Musbat topilmalar', query.dateFrom || query.dateTo ? `${query.dateFrom ?? '…'} — ${query.dateTo ?? today}` : null, Number((query.dateTo ?? today).slice(0, 4)));
    row = headerRows(ws, row, head);
    const cells = rows.map((f, i): Cell[] => [
      i + 1,
      formatDateTime(f.foundAt, s.timezone),
      f.patient ? `${fullName(f.patient)} (${f.patient.patientCode})` : `${f.site!.organization}: ${f.site!.name} (${f.site!.barcode})`,
      f.patient?.birthDate ? f.patient.birthDate.split('-').reverse().join('.') : null,
      f.patient?.address ?? f.site?.address ?? null,
      itemsText(f.items) + (f.isPreliminary ? ' (dastlabki)' : ''),
      STATE_LABEL[f.state] + (f.notRequiredReason && f.state === 'NOT_REQUIRED' ? `: ${f.notRequiredReason}` : ''),
      f.notifications.map((n) => [n.recipient, formatDateTime(n.notifiedAt, s.timezone), n.channel, n.reference && `№ ${n.reference}`].filter(Boolean).join(', ')).join('; '),
    ]);
    const first = row;
    row = dataRows(ws, row, cells);
    for (let r = first; r < row; r++) ws.getRow(r).alignment = { vertical: 'top', wrapText: true };
    signature(ws, row, null);
    await this.log(this.dataSource.manager, user, meta, AuditAction.EXPORT, null, `Findings exported: ${rows.length}`, undefined, { state: query.state ?? null, dateFrom: query.dateFrom ?? null, dateTo: query.dateTo ?? null, rows: rows.length });
    return { name: `topilmalar-${formatDate(new Date(), s.timezone)}.xlsx`, data: Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer) };
  }

  private async findOne(id: string): Promise<FindingView> {
    const [view] = await this.views([id]);
    return view;
  }

  private async load(query: FindingQueryDto, limit: number, skip: number): Promise<{ rows: FindingView[]; total: number }> {
    const range = dayRangeToUtc(await this.settings.getTimezone(), query.dateFrom, query.dateTo);
    const rows = await this.dataSource.query<{ id: string; total: number }[]>(
      `SELECT f.id, count(*) OVER ()::int AS total
         FROM lab_findings f
         LEFT JOIN patients p ON p.id = f.patient_id
         LEFT JOIN lab_samples s ON s.id = f.sample_id
         LEFT JOIN sampling_acts a ON a.id = s.sampling_act_id
         LEFT JOIN lab_sample_objects o ON o.sample_id = s.id
        WHERE ($1::timestamptz IS NULL OR f.found_at >= $1) AND ($2::timestamptz IS NULL OR f.found_at < $2)
          AND ($3::text IS NULL OR ${STATE_SQL} = $3)
          AND ($4::text IS NULL OR concat_ws(' ', p.last_name, p.first_name, p.middle_name) ILIKE $4 ESCAPE '\\' OR p.patient_code ILIKE $4 ESCAPE '\\'
               OR a.organization ILIKE $4 ESCAPE '\\' OR o.name ILIKE $4 ESCAPE '\\' OR s.barcode ILIKE $4 ESCAPE '\\' OR f.title ILIKE $4 ESCAPE '\\'
               OR EXISTS (SELECT 1 FROM jsonb_array_elements(f.items) i WHERE i->>'name' ILIKE $4 ESCAPE '\\'))
        ORDER BY f.found_at DESC, f.id LIMIT $5 OFFSET $6`,
      [range.from ?? null, range.to ?? null, query.state ?? null, query.search ? `%${escapeLike(query.search)}%` : null, limit, skip],
    );
    return { rows: await this.views(rows.map((r) => r.id)), total: rows[0]?.total ?? 0 };
  }

  private async views(ids: string[]): Promise<FindingView[]> {
    if (!ids.length) return [];
    const [findings, notifications] = await Promise.all([
      this.dataSource
        .getRepository(LabFinding)
        .createQueryBuilder('f')
        .leftJoinAndSelect('f.patient', 'p')
        .leftJoinAndSelect('f.sample', 's')
        .leftJoinAndSelect('s.samplingAct', 'a')
        .leftJoinAndSelect('s.object', 'o')
        .leftJoin('f.notRequiredBy', 'nb')
        .addSelect(['nb.id', 'nb.firstName', 'nb.lastName'])
        .where('f.id = ANY(:ids)', { ids })
        .getMany(),
      this.dataSource
        .getRepository(LabFindingNotification)
        .createQueryBuilder('n')
        .leftJoin('n.createdBy', 'u')
        .addSelect(['u.id', 'u.firstName', 'u.lastName'])
        .where('n.findingId = ANY(:ids)', { ids })
        .orderBy('n.notifiedAt')
        .addOrderBy('n.id')
        .getMany(),
    ]);
    const byId = new Map(findings.map((f) => [f.id, f]));
    return ids.map((id) => {
      const f = byId.get(id)!;
      const own = notifications.filter((n) => n.findingId === id);
      const { patient: p, sample } = f;
      return {
        id,
        branchId: f.branchId,
        state: findingState(f, own.map((n) => n.createdAt)),
        title: f.title,
        items: f.items,
        isPreliminary: f.isPreliminary,
        foundAt: f.foundAt,
        changedAt: f.changedAt,
        patient: p ? { id: p.id, patientCode: p.patientCode, firstName: p.firstName, lastName: p.lastName, middleName: p.middleName, birthDate: p.birthDate, phone: p.phone, address: p.address } : null,
        site: sample?.samplingAct
          ? { organization: sample.samplingAct.organization, objectName: sample.samplingAct.objectName, address: sample.samplingAct.address, name: sample.object?.name ?? '', barcode: sample.barcode }
          : null,
        notifications: own.map(({ id: nid, recipient, channel, reference, note, notifiedAt, createdAt, createdBy }) => ({ id: nid, recipient, channel, reference, note, notifiedAt, createdAt, createdBy: createdBy ?? null })),
        notRequiredReason: f.notRequiredReason,
        notRequiredBy: f.notRequiredBy ?? null,
        withdrawnAt: f.withdrawnAt,
        withdrawReason: f.withdrawReason,
      };
    });
  }

  private async lock(manager: EntityManager, id: string): Promise<LabFinding> {
    const finding = await manager.getRepository(LabFinding).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!finding) throw new NotFoundException('Finding not found');
    return finding;
  }

  private log(
    manager: EntityManager,
    user: AuthUser,
    meta: RequestMeta,
    action: AuditAction,
    entityId: string | null,
    description: string,
    oldValue?: Record<string, unknown>,
    newValue?: Record<string, unknown>,
  ): Promise<void> {
    return this.audit.log({ userId: user.id, action, module: AUDIT_MODULES.LAB_REGISTERS, entity: 'LabFinding', entityId, oldValue, newValue, description, meta }, manager);
  }
}
