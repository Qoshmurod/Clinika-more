import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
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
import { Equipment } from '../equipment/entities/equipment.entity';
import { Cell, dataRows, headerRows, signature, titleRows } from '../lab-control/xlsx-layout';
import type { SampleStatus } from '../lab-samples/domain/sample-rules';
import { LabSample } from '../lab-samples/entities/lab-sample.entity';
import { SettingsService } from '../settings/settings.service';
import { canDispose, DisposalItemKind, DisposalState, disposalState, itemProblem } from './domain/disposal';
import { CreateDisposalDto, DisposalCandidatesQueryDto, DisposalQueryDto } from './dto/lab-disposal.dto';
import { LabDisposal, LabDisposalItem } from './entities/lab-disposal.entities';

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface DisposalView {
  id: string;
  number: number;
  state: DisposalState;
  disposedAt: Date;
  method: string;
  conditions: string | null;
  equipment: { id: string; name: string; inventoryNumber: string | null } | null;
  performedBy: string | null;
  note: string | null;
  items: { id: string; kind: DisposalItemKind; sample: { id: string; barcode: string; sampleType: string } | null; name: string | null; quantity: string | null }[];
  createdBy: UserRef;
  createdAt: Date;
  confirmedBy: UserRef;
  confirmedAt: Date | null;
  cancelledBy: UserRef;
  cancelledAt: Date | null;
  cancelReason: string | null;
}

export interface DisposalCandidate {
  id: string;
  barcode: string;
  sampleType: string;
  status: SampleStatus;
  finishedAt: Date;
}

const EXPORT_LIMIT = 5000;
const CANDIDATE_LIMIT = 300;
const STATE_SQL = `CASE WHEN d.cancelled_at IS NOT NULL THEN 'CANCELLED' WHEN d.needs_confirmation AND d.confirmed_at IS NULL THEN 'WAITING' ELSE 'DONE' END`;
const KIND_LABEL: Record<DisposalItemKind, string> = { SAMPLE: 'Namuna', CULTURE: 'Kultura', OTHER: 'Boshqa' };
const PROBLEM = {
  'sample-missing': 'Choose the sample',
  'name-missing': 'Write what is disposed of',
  repeated: 'A sample is listed twice',
} as const;

/** Log of samples and cultures made harmless: what, how, when, by whom, with a second person where the laboratory wants one. */
@Injectable()
export class LabDisposalsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  async list(query: DisposalQueryDto): Promise<Paginated<DisposalView>> {
    const { rows, total } = await this.load(query, query.limit, query.skip);
    return paginated(rows, total, query.page, query.limit);
  }

  /** Finished samples nobody has written down yet, oldest first. */
  candidates(query: DisposalCandidatesQueryDto): Promise<DisposalCandidate[]> {
    return this.dataSource.query(
      `SELECT * FROM (
         SELECT s.id, s.barcode, s.sample_type AS "sampleType", s.status, coalesce(s.ready_at, s.rejected_at, s.updated_at) AS "finishedAt"
           FROM lab_samples s
          WHERE s.status IN ('READY', 'REJECTED')
            AND ($1::text IS NULL OR s.barcode ILIKE $1 ESCAPE '\\' OR s.sample_type ILIKE $1 ESCAPE '\\')
            AND NOT EXISTS (SELECT 1 FROM lab_disposal_items i WHERE i.sample_id = s.id AND i.kind = 'SAMPLE' AND i.active)) x
        WHERE "finishedAt" <= now() - make_interval(days => $2::int)
        ORDER BY "finishedAt", barcode LIMIT ${CANDIDATE_LIMIT}`,
      [query.search ? `%${escapeLike(query.search)}%` : null, query.olderThanDays ?? 0],
    );
  }

  /** Methods written before and devices to choose from. */
  async options(): Promise<{ methods: { method: string; conditions: string | null }[]; equipment: { id: string; name: string; inventoryNumber: string | null }[]; needsConfirmation: boolean }> {
    const [methods, equipment, { disposalNeedsConfirmation }] = await Promise.all([
      this.dataSource.query<{ method: string; conditions: string | null }[]>(
        `SELECT method, conditions FROM (SELECT DISTINCT ON (method) method, conditions, created_at FROM lab_disposals WHERE cancelled_at IS NULL ORDER BY method, created_at DESC) x ORDER BY created_at DESC LIMIT 20`,
      ),
      this.dataSource.getRepository(Equipment).find({ where: { status: In(['ACTIVE']) }, select: { id: true, name: true, inventoryNumber: true }, order: { name: 'ASC' } }),
      this.settings.getAll(),
    ]);
    return { methods, equipment: equipment.map(({ id, name, inventoryNumber }) => ({ id, name, inventoryNumber })), needsConfirmation: disposalNeedsConfirmation };
  }

  async create(dto: CreateDisposalDto, user: AuthUser, meta: RequestMeta): Promise<DisposalView> {
    const problem = itemProblem(dto.items);
    if (problem) throw new BadRequestException(PROBLEM[problem]);
    const disposedAt = new Date(dto.disposedAt);
    if (disposedAt.getTime() > Date.now() + 60_000) throw new BadRequestException('The date is in the future');
    const { disposalNeedsConfirmation: needsConfirmation } = await this.settings.getAll();
    const id = await this.dataSource.transaction(async (manager) => {
      if (dto.equipmentId && !(await manager.getRepository(Equipment).exists({ where: { id: dto.equipmentId } }))) throw new BadRequestException('Equipment not found');
      await this.checkSamples(manager, dto, disposedAt);
      const { identifiers } = await manager.getRepository(LabDisposal).insert({
        disposedAt,
        method: dto.method,
        conditions: dto.conditions ?? null,
        equipmentId: dto.equipmentId ?? null,
        performedBy: dto.performedBy ?? null,
        note: dto.note ?? null,
        needsConfirmation,
        createdById: user.id,
        createdAt: new Date(),
      });
      const disposalId = identifiers[0].id as string;
      await manager
        .getRepository(LabDisposalItem)
        .insert(dto.items.map((i, position) => ({ disposalId, position, kind: i.kind, sampleId: i.sampleId ?? null, name: i.kind === 'SAMPLE' ? null : (i.name ?? null), quantity: i.quantity ?? null })));
      await this.log(manager, user, meta, AuditAction.CREATE, disposalId, `Disposal written down: ${dto.items.length} items`, undefined, { ...dto });
      return disposalId;
    });
    return this.one(id);
  }

  async confirm(id: string, user: AuthUser, meta: RequestMeta): Promise<DisposalView> {
    await this.dataSource.transaction(async (manager) => {
      const disposal = await this.lock(manager, id);
      if (disposalState(disposal) !== 'WAITING') throw new ConflictException({ message: 'The entry is not waiting for confirmation', code: 'DISPOSAL_STATE' });
      if (disposal.createdById === user.id) throw new ForbiddenException({ message: 'Another person has to confirm the disposal', code: 'SAME_PERSON' });
      await manager.getRepository(LabDisposal).update(id, { confirmedAt: new Date(), confirmedById: user.id });
      await this.log(manager, user, meta, AuditAction.UPDATE, id, `Disposal confirmed: № ${disposal.number}`);
    });
    return this.one(id);
  }

  /** The entry stays in the log; its samples can be written down again. */
  async cancel(id: string, reason: string, user: AuthUser, meta: RequestMeta): Promise<DisposalView> {
    await this.dataSource.transaction(async (manager) => {
      const disposal = await this.lock(manager, id);
      if (disposal.cancelledAt) throw new ConflictException({ message: 'The entry is already cancelled', code: 'DISPOSAL_STATE' });
      await manager.getRepository(LabDisposal).update(id, { cancelledAt: new Date(), cancelledById: user.id, cancelReason: reason });
      await manager.getRepository(LabDisposalItem).update({ disposalId: id }, { active: false });
      await this.log(manager, user, meta, AuditAction.CANCEL, id, `Disposal cancelled: № ${disposal.number}`, { state: disposalState(disposal) }, { reason });
    });
    return this.one(id);
  }

  async exportXlsx(query: DisposalQueryDto, user: AuthUser, meta: RequestMeta): Promise<{ name: string; data: Buffer }> {
    const s = await this.settings.getAll();
    const { rows, total } = await this.load(query, EXPORT_LIMIT, 0);
    if (total > EXPORT_LIMIT) throw new BadRequestException({ message: 'Too many rows: choose a shorter period', code: 'PERIOD_TOO_LONG' });
    rows.reverse(); // a log reads from the first entry down
    const today = dateInTz(s.timezone);
    const who = (u: UserRef) => (u ? `${u.lastName} ${u.firstName}` : '');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Yo‘q qilish jurnali');
    ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    const head = [
      { h: '№', w: 6 },
      { h: 'Sana va vaqt', w: 17 },
      { h: 'Nima yo‘q qilindi', w: 50 },
      { h: 'Usul va sharoit', w: 34 },
      { h: 'Uskuna', w: 24 },
      { h: 'Kim bajardi', w: 24 },
      { h: 'Ikkinchi shaxs', w: 24 },
      { h: 'Izoh', w: 30 },
    ];
    let row = titleRows(ws, head.length, s, 'Namuna va kulturalarni yo‘q qilish jurnali', query.dateFrom || query.dateTo ? `${query.dateFrom ?? '…'} — ${query.dateTo ?? today}` : null, Number((query.dateTo ?? today).slice(0, 4)));
    row = headerRows(ws, row, head);
    const first = row;
    row = dataRows(
      ws,
      row,
      rows.map((d): Cell[] => [
        d.number,
        formatDateTime(d.disposedAt, s.timezone),
        d.items.map((i) => [KIND_LABEL[i.kind], i.sample && `${i.sample.barcode} (${i.sample.sampleType})`, i.name, i.quantity].filter(Boolean).join(', ')).join('\n'),
        [d.method, d.conditions].filter(Boolean).join('\n'),
        [d.equipment?.name, d.equipment?.inventoryNumber && `inv. № ${d.equipment.inventoryNumber}`].filter(Boolean).join(', '),
        d.performedBy ? `${d.performedBy}\n(yozdi: ${who(d.createdBy)})` : who(d.createdBy),
        d.confirmedAt ? `${who(d.confirmedBy)}, ${formatDateTime(d.confirmedAt, s.timezone)}` : d.state === 'WAITING' ? 'tasdiqlanmagan' : '',
        [d.note, d.cancelReason && `BEKOR QILINGAN: ${d.cancelReason}`].filter(Boolean).join('\n'),
      ]),
    );
    for (let r = first; r < row; r++) ws.getRow(r).alignment = { vertical: 'top', wrapText: true };
    signature(ws, row, null);
    await this.log(this.dataSource.manager, user, meta, AuditAction.EXPORT, null, `Disposal log exported: ${rows.length}`, undefined, { state: query.state ?? null, dateFrom: query.dateFrom ?? null, dateTo: query.dateTo ?? null, rows: rows.length });
    return { name: `yoq-qilish-jurnali-${formatDate(new Date(), s.timezone)}.xlsx`, data: Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer) };
  }

  // ---- helpers ----

  /** Samples stay locked until the entry is saved, so that a status change cannot slip in between. */
  private async checkSamples(manager: EntityManager, dto: CreateDisposalDto, disposedAt: Date): Promise<void> {
    const ids = [...new Set(dto.items.flatMap((i) => (i.sampleId ? [i.sampleId] : [])))];
    if (!ids.length) return;
    const samples = await manager.getRepository(LabSample).createQueryBuilder('s').setLock('pessimistic_write').where('s.id = ANY(:ids)', { ids }).orderBy('s.id').getMany();
    if (samples.length !== ids.length) throw new BadRequestException('Sample not found');
    const whole = new Set(dto.items.filter((i) => i.kind === 'SAMPLE').map((i) => i.sampleId));
    const open = samples.filter((s) => whole.has(s.id) && !canDispose(s.status));
    if (open.length) throw new ConflictException({ message: 'The analysis of a sample is not finished', code: 'SAMPLE_STATUS', details: { barcodes: open.map((s) => s.barcode) } });
    if (samples.some((s) => isMinuteBefore(disposedAt, s.receivedAt))) throw new BadRequestException('The sample was received after this time');
    const taken = await manager.getRepository(LabDisposalItem).exists({ where: { sampleId: In([...whole] as string[]), kind: 'SAMPLE', active: true } });
    if (taken) throw new ConflictException({ message: 'A sample is already in the disposal log', code: 'SAMPLE_DISPOSED' });
  }

  private async load(query: DisposalQueryDto, limit: number, skip: number): Promise<{ rows: DisposalView[]; total: number }> {
    const range = dayRangeToUtc(await this.settings.getTimezone(), query.dateFrom, query.dateTo);
    const rows = await this.dataSource.query<{ id: string; total: number }[]>(
      `SELECT d.id, count(*) OVER ()::int AS total
         FROM lab_disposals d
        WHERE ($1::timestamptz IS NULL OR d.disposed_at >= $1) AND ($2::timestamptz IS NULL OR d.disposed_at < $2)
          AND ($3::text IS NULL OR ${STATE_SQL} = $3)
          AND ($4::text IS NULL OR d.method ILIKE $4 ESCAPE '\\' OR d.performed_by ILIKE $4 ESCAPE '\\'
               OR EXISTS (SELECT 1 FROM lab_disposal_items i LEFT JOIN lab_samples s ON s.id = i.sample_id
                           WHERE i.disposal_id = d.id AND (i.name ILIKE $4 ESCAPE '\\' OR s.barcode ILIKE $4 ESCAPE '\\')))
        ORDER BY d.disposed_at DESC, d.number DESC LIMIT $5 OFFSET $6`,
      [range.from ?? null, range.to ?? null, query.state ?? null, query.search ? `%${escapeLike(query.search)}%` : null, limit, skip],
    );
    return { rows: await this.views(rows.map((r) => r.id)), total: rows[0]?.total ?? 0 };
  }

  private async one(id: string): Promise<DisposalView> {
    return (await this.views([id]))[0];
  }

  private async views(ids: string[]): Promise<DisposalView[]> {
    if (!ids.length) return [];
    const rows = await this.dataSource.getRepository(LabDisposal).find({ where: { id: In(ids) }, relations: { equipment: true, createdBy: true, confirmedBy: true, cancelledBy: true } });
    const items = await this.dataSource.getRepository(LabDisposalItem).find({ where: { disposalId: In(ids) }, relations: { sample: true }, order: { position: 'ASC' } });
    const byId = new Map(rows.map((d) => [d.id, d]));
    return ids.map((id) => {
      const d = byId.get(id)!;
      return {
        id,
        number: d.number,
        state: disposalState(d),
        disposedAt: d.disposedAt,
        method: d.method,
        conditions: d.conditions,
        equipment: d.equipment ? { id: d.equipment.id, name: d.equipment.name, inventoryNumber: d.equipment.inventoryNumber } : null,
        performedBy: d.performedBy,
        note: d.note,
        items: items
          .filter((i) => i.disposalId === id)
          .map((i) => ({ id: i.id, kind: i.kind, sample: i.sample ? { id: i.sample.id, barcode: i.sample.barcode, sampleType: i.sample.sampleType } : null, name: i.name, quantity: i.quantity })),
        createdBy: pickUserRef(d.createdBy),
        createdAt: d.createdAt,
        confirmedBy: pickUserRef(d.confirmedBy),
        confirmedAt: d.confirmedAt,
        cancelledBy: pickUserRef(d.cancelledBy),
        cancelledAt: d.cancelledAt,
        cancelReason: d.cancelReason,
      };
    });
  }

  private async lock(manager: EntityManager, id: string): Promise<LabDisposal> {
    const disposal = await manager.getRepository(LabDisposal).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!disposal) throw new NotFoundException('Disposal entry not found');
    return disposal;
  }

  private log(manager: EntityManager, user: AuthUser, meta: RequestMeta, action: AuditAction, entityId: string | null, description: string, oldValue?: Record<string, unknown>, newValue?: Record<string, unknown>): Promise<void> {
    return this.audit.log({ userId: user.id, action, module: AUDIT_MODULES.LAB_SAMPLES, entity: 'LabDisposal', entityId, oldValue, newValue, description, meta }, manager);
  }
}
