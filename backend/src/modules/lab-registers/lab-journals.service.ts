import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { DataSource } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { DateRangeQueryDto } from '../../common/dto/date-range-query.dto';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { dateInTz, dayRangeToUtc } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { dataRows, headerRows, signature, titleRows } from '../lab-control/xlsx-layout';
import { SettingsService } from '../settings/settings.service';
import { JournalColumnKey, journalCells, JournalRow } from './domain/journal-columns';
import { SaveJournalDto } from './dto/lab-registers.dto';
import { LabJournal } from './entities/lab-journal.entity';
import { EXPORT_LIMIT } from './lab-findings.service';

export type JournalView = Omit<LabJournal, 'createdAt' | 'updatedAt'>;

const toView = ({ createdAt: _createdAt, updatedAt: _updatedAt, ...journal }: LabJournal): JournalView => journal;
const MAX_DAYS = 366;

const WIDTH: Partial<Record<JournalColumnKey, number>> = { NUMBER: 6, GENDER: 8, POSITIVE: 9, BIRTH_DATE: 12, RESULT_AT: 12, SUBJECT: 32, ADDRESS: 28, ORGANIZATION: 28, SERVICES: 32, RESULT: 46, SENSITIVITY: 40 };

/**
 * One row per sample received in the period, with its approved results.
 * $1, $2: period; $3: source; $4: services (empty = all); $5, $6: limit and offset.
 * With services chosen, only their indicators are shown (all of them when the services have none in the catalog).
 */
const ROWS_SQL = `
WITH wanted AS (SELECT test_id FROM service_lab_tests WHERE service_id = ANY($4::uuid[])),
picked AS (
  SELECT s.*, count(*) OVER ()::int AS total FROM lab_samples s
   WHERE s.received_at >= $1 AND s.received_at < $2
     AND ($3 = 'ALL' OR ($3 = 'PATIENT') = (s.patient_id IS NOT NULL))
     AND (cardinality($4::uuid[]) = 0
          OR EXISTS (SELECT 1 FROM queue_ticket_services q WHERE q.ticket_id = s.queue_ticket_id AND q.service_id = ANY($4::uuid[]))
          OR EXISTS (SELECT 1 FROM test_protocols tp JOIN test_protocol_services ps ON ps.protocol_id = tp.id WHERE tp.sample_id = s.id AND ps.service_id = ANY($4::uuid[])))
   ORDER BY s.received_at, s.barcode LIMIT $5 OFFSET $6
)
SELECT s.total, s.received_at AS "receivedAt", s.barcode, s.sample_type AS "sampleType", s.analysis_started_at AS "startedAt",
  CASE WHEN s.status = 'REJECTED' THEN s.reject_reason END AS "rejectReason",
  CASE WHEN p.id IS NOT NULL THEN json_build_object('firstName', p.first_name, 'lastName', p.last_name, 'middleName', p.middle_name, 'code', p.patient_code,
    'birthDate', p.birth_date, 'gender', p.gender, 'address', p.address, 'phone', p.phone) END AS patient,
  CASE WHEN a.id IS NOT NULL THEN json_build_object('actNumber', a.act_number, 'organization', a.organization, 'objectName', a.object_name, 'address', a.address, 'name', o.name) END AS site,
  ARRAY(SELECT q.service_name FROM queue_ticket_services q WHERE q.ticket_id = s.queue_ticket_id AND (cardinality($4::uuid[]) = 0 OR q.service_id = ANY($4::uuid[]))
        UNION SELECT ms.name FROM test_protocol_services ps JOIN services ms ON ms.id = ps.service_id
               WHERE ps.protocol_id = tp.id AND (cardinality($4::uuid[]) = 0 OR ps.service_id = ANY($4::uuid[])) ORDER BY 1) AS services,
  COALESCE(rep.results, prot.results, '[]') AS results,
  COALESCE(iso.isolates, '[]') AS isolates,
  COALESCE(rep.approved_at, tp.approved_at) AS "resultAt",
  (SELECT json_build_object('firstName', u.first_name, 'lastName', u.last_name) FROM users u WHERE u.id = COALESCE(s.analysis_started_by_id, s.ready_by_id)) AS "performedBy",
  (SELECT json_build_object('firstName', u.first_name, 'lastName', u.last_name) FROM users u WHERE u.id = COALESCE(rep.approved_by_id, tp.approved_by_id)) AS "approvedBy"
FROM picked s
LEFT JOIN patients p ON p.id = s.patient_id
LEFT JOIN sampling_acts a ON a.id = s.sampling_act_id
LEFT JOIN lab_sample_objects o ON o.sample_id = s.id
LEFT JOIN test_protocols tp ON tp.sample_id = s.id AND tp.status = 'APPROVED'
LEFT JOIN LATERAL (
  SELECT array_agg(r.id) AS ids FROM lab_reports r
   WHERE r.status = 'APPROVED' AND s.status <> 'REJECTED'
     AND (r.lab_result_id = s.lab_result_id OR (s.lab_result_id IS NULL AND r.queue_ticket_id = s.queue_ticket_id))
     AND (NOT EXISTS (SELECT 1 FROM wanted) OR EXISTS (SELECT 1 FROM lab_report_values v WHERE v.report_id = r.id AND v.test_id IN (SELECT test_id FROM wanted)))
) found ON true
LEFT JOIN LATERAL (
  SELECT max(r.approved_at) AS approved_at, (array_agg(r.approved_by_id ORDER BY r.approved_at DESC))[1] AS approved_by_id,
    (SELECT json_agg(json_build_object('name', v.test_name, 'value', concat_ws(' ', COALESCE(v.value_text, trim_scale(v.value_numeric)::text), v.unit), 'positive', v.is_positive) ORDER BY v.sort_order, v.test_name)
       FROM lab_report_values v WHERE v.report_id = ANY(found.ids) AND (v.value_text IS NOT NULL OR v.value_numeric IS NOT NULL)
        AND (NOT EXISTS (SELECT 1 FROM wanted) OR v.test_id IN (SELECT test_id FROM wanted))) AS results
    FROM lab_reports r WHERE r.id = ANY(found.ids)
) rep ON true
LEFT JOIN LATERAL (
  SELECT json_agg(json_build_object('name', i.organism_name, 'quantity', i.quantity, 'positive', org.is_reportable, 'sensitivities',
      ARRAY(SELECT x.antibiotic_name || ' ' || x.category FROM lab_isolate_sensitivities x WHERE x.isolate_id = i.id AND x.category IS NOT NULL ORDER BY x.position)) ORDER BY i.position) AS isolates
    FROM lab_report_isolates i JOIN lab_organisms org ON org.id = i.organism_id WHERE i.report_id = ANY(found.ids)
) iso ON true
LEFT JOIN LATERAL (
  SELECT json_agg(json_build_object('name', v.test_name, 'value', concat_ws(' ', v.value, v.unit), 'positive', COALESCE(NOT v.conforms, false)) ORDER BY v.position) AS results
    FROM test_protocol_values v WHERE v.protocol_id = tp.id AND v.value IS NOT NULL AND (NOT EXISTS (SELECT 1 FROM wanted) OR v.test_id IN (SELECT test_id FROM wanted))
) prot ON true
ORDER BY s.received_at, s.barcode`;

/** Registration journals. The application ships none: the laboratory copies the columns of its own paper journal. */
@Injectable()
export class LabJournalsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  async findAll(): Promise<JournalView[]> {
    return (await this.dataSource.getRepository(LabJournal).find({ order: { name: 'ASC' } })).map(toView);
  }

  async save(id: string | null, dto: SaveJournalDto, user: AuthUser, meta: RequestMeta): Promise<JournalView> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(LabJournal);
      const old = id ? await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } }) : null;
      if (id && !old) throw new NotFoundException('Journal not found');
      const taken = repo.createQueryBuilder('j').where('lower(j.name) = lower(:name)', { name: dto.name });
      if (id) taken.andWhere('j.id <> :id', { id });
      if (await taken.getExists()) throw new ConflictException({ message: 'This name is already used', code: 'NAME_TAKEN' });
      const oldValue = old ? toView(old) : undefined;
      const saved = toView(await repo.save(repo.create({ ...old, ...dto })));
      await this.audit.log(
        {
          userId: user.id,
          action: old ? AuditAction.UPDATE : AuditAction.CREATE,
          module: AUDIT_MODULES.LAB_REGISTERS,
          entity: 'LabJournal',
          entityId: saved.id,
          oldValue,
          newValue: saved,
          description: `Laboratory journal ${old ? 'changed' : 'added'}: ${saved.name}`,
          meta,
        },
        manager,
      );
      return saved;
    });
  }

  /** Cells in the order of the journal's columns. */
  async rows(id: string, query: DateRangeQueryDto): Promise<Paginated<string[]>> {
    const { rows, total } = await this.load(await this.get(id), query, query.limit, query.skip);
    return paginated(rows, total, query.page, query.limit);
  }

  async exportXlsx(id: string, query: DateRangeQueryDto, user: AuthUser, meta: RequestMeta): Promise<{ name: string; data: Buffer }> {
    const journal = await this.get(id);
    const { rows, total, from, to } = await this.load(journal, query, EXPORT_LIMIT, 0);
    if (total > EXPORT_LIMIT) throw new BadRequestException({ message: 'Too many rows: choose a shorter period', code: 'PERIOD_TOO_LONG' });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Jurnal');
    ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    let row = titleRows(ws, Math.max(5, journal.columns.length), await this.settings.getAll(), journal.name, `${from} — ${to}`, Number(to.slice(0, 4)));
    row = headerRows(ws, row, journal.columns.map((c) => ({ h: c.title, w: WIDTH[c.key] ?? 18 })), 1);
    const first = row;
    row = dataRows(ws, row, rows);
    for (let r = first; r < row; r++) ws.getRow(r).alignment = { vertical: 'top', wrapText: true };
    signature(ws, row, null);
    await this.audit.log({
      userId: user.id,
      action: AuditAction.EXPORT,
      module: AUDIT_MODULES.LAB_REGISTERS,
      entity: 'LabJournal',
      entityId: id,
      newValue: { dateFrom: from, dateTo: to, rows: rows.length },
      description: `Laboratory journal exported: ${journal.name}, ${from} — ${to}`,
      meta,
    });
    return { name: `${journal.name.replace(/[\\/:*?"<>|]+/g, ' ').trim()} ${from}_${to}.xlsx`, data: Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer) };
  }

  private async get(id: string): Promise<LabJournal> {
    const journal = await this.dataSource.getRepository(LabJournal).findOneBy({ id });
    if (!journal) throw new NotFoundException('Journal not found');
    return journal;
  }

  private async load(journal: LabJournal, query: DateRangeQueryDto, limit: number, skip: number): Promise<{ rows: string[][]; total: number; from: string; to: string }> {
    const tz = await this.settings.getTimezone();
    const to = query.dateTo ?? dateInTz(tz);
    const from = query.dateFrom ?? `${to.slice(0, 8)}01`;
    if (to < from) throw new BadRequestException('dateTo is before dateFrom');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_DAYS) throw new BadRequestException('At most one year');
    const range = dayRangeToUtc(tz, from, to);
    const found = await this.dataSource.query<(JournalRow & { total: number })[]>(ROWS_SQL, [range.from, range.to, journal.source, journal.serviceIds, limit, skip]);
    return { rows: found.map((r, i) => journalCells(journal.columns, r, skip + i + 1, tz)), total: found[0]?.total ?? 0, from, to };
  }
}
