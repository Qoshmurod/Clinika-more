import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { hasAnyPermission } from '../../common/permissions/effective-permissions';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { pickUserRef } from '../../common/utils/person.util';
import { dateInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { ControlAlertsService } from '../control-alerts/control-alerts.service';
import { Equipment } from '../equipment/entities/equipment.entity';
import { MedicalService } from '../services/entities/service.entity';
import { SettingsService } from '../settings/settings.service';
import { analyzerDay, AnalyzerDay, counterEntryError } from './domain/analyzer-recon';
import { daysBetween } from './domain/reagent-control';
import { AnalyzerCountDto, CorrectAnalyzerCountDto, ReconciliationQueryDto, ServiceAnalyzersDto } from './dto/lab-control.dto';
import { AnalyzerCount, ServiceAnalyzer } from './entities/analyzer.entities';
import { LINE_QTY_SQL, PAID_TICKET_SQL, REGISTERED_FROM_SQL, SITE_TESTS_FROM_SQL } from './registered-tests';

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface AnalyzerView {
  id: string;
  name: string;
  model: string | null;
  serialNumber: string | null;
  status: string;
  services: { serviceId: string; name: string; code: string; runs: number }[];
  lastCount: { day: string; readingEnd: number } | null;
}

export interface AnalyzerCountView {
  id: string;
  day: string;
  readingStart: number;
  readingEnd: number;
  qcRuns: number;
  repeatRuns: number;
  note: string | null;
  enteredBy: UserRef;
  createdAt: Date;
  correctedAt: Date | null;
  correctedBy: UserRef;
  correctionReason: string | null;
}

export interface ReconciliationRow extends Partial<AnalyzerDay> {
  equipmentId: string;
  equipmentName: string;
  day: string;
  /** No counter was written for a day with registered tests. */
  missingEntry: boolean;
  count: AnalyzerCountView | null;
  registered: number;
  unpaid: number;
}

export interface ReconciliationReport {
  dateFrom: string;
  dateTo: string;
  tolerance: number;
  rows: ReconciliationRow[];
  totals: { runs: number; patientRuns: number; registered: number; unpaid: number; unregistered: number; missingBefore: number; flaggedDays: number; missingEntries: number };
}

const ERROR_TEXT: Record<string, string> = {
  NOT_WHOLE: 'Hisoblagich qiymatlari butun son bo‘lishi kerak',
  END_BEFORE_START: 'Kun oxiridagi ko‘rsatkich boshidagidan kichik bo‘lmasligi kerak',
  TOO_MANY_CONTROLS: 'Nazorat va takroriy o‘lchovlar kunlik o‘lchovlardan ko‘p bo‘lishi mumkin emas',
};

const presentCount = (c: AnalyzerCount): AnalyzerCountView => ({
  id: c.id,
  day: c.day,
  readingStart: c.readingStart,
  readingEnd: c.readingEnd,
  qcRuns: c.qcRuns,
  repeatRuns: c.repeatRuns,
  note: c.note,
  enteredBy: pickUserRef(c.enteredBy),
  createdAt: c.createdAt,
  correctedAt: c.correctedAt,
  correctedBy: pickUserRef(c.correctedBy),
  correctionReason: c.correctionReason,
});

/** How far back a missed day can still be written. */
export const COUNT_BACKFILL_DAYS = 31;

/** Analyzer daily counters vs registered tests: the laborant writes the counter, the report shows unregistered runs. */
@Injectable()
export class AnalyzerReconService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly alerts: ControlAlertsService,
  ) {}

  /** Analyzers = equipment that has services mapped to it, plus every active device (to map them). */
  async analyzers(): Promise<AnalyzerView[]> {
    const equipment = await this.dataSource.getRepository(Equipment).find({ where: { status: In(['ACTIVE', 'REPAIR']) }, order: { name: 'ASC' } });
    if (!equipment.length) return [];
    const ids = equipment.map((e) => e.id);
    const links = await this.dataSource
      .getRepository(ServiceAnalyzer)
      .find({ where: { equipmentId: In(ids) }, relations: { service: true }, order: { service: { name: 'ASC' } } });
    const last = await this.dataSource.query<{ equipment_id: string; day: string; reading_end: string }[]>(
      `SELECT DISTINCT ON (equipment_id) equipment_id, to_char(day, 'YYYY-MM-DD') AS day, reading_end FROM analyzer_counts
        WHERE equipment_id = ANY($1::uuid[]) ORDER BY equipment_id, day DESC`,
      [ids],
    );
    const lastBy = new Map(last.map((l) => [l.equipment_id, { day: l.day, readingEnd: Number(l.reading_end) }]));
    return equipment.map((e) => ({
      id: e.id,
      name: e.name,
      model: e.model,
      serialNumber: e.serialNumber,
      status: e.status,
      services: links.filter((l) => l.equipmentId === e.id).map((l) => ({ serviceId: l.serviceId, name: l.service!.name, code: l.service!.code, runs: l.runs })),
      lastCount: lastBy.get(e.id) ?? null,
    }));
  }

  /** Replaces the services run on this analyzer. */
  async setServices(equipmentId: string, dto: ServiceAnalyzersDto, user: AuthUser, meta: RequestMeta): Promise<AnalyzerView> {
    await this.dataSource.transaction(async (manager) => {
      const equipment = await manager.getRepository(Equipment).findOne({ where: { id: equipmentId } });
      if (!equipment) throw new NotFoundException('Uskuna topilmadi');
      const serviceIds = [...new Set(dto.items.map((i) => i.serviceId))];
      if (serviceIds.length !== dto.items.length) throw new BadRequestException('Bir xizmat ikki marta tanlangan');
      if (serviceIds.length) {
        const found = await manager.getRepository(MedicalService).count({ where: { id: In(serviceIds) } });
        if (found !== serviceIds.length) throw new BadRequestException('Xizmat topilmadi');
      }
      const repo = manager.getRepository(ServiceAnalyzer);
      const before = await repo.find({ where: { equipmentId } });
      await repo.delete({ equipmentId });
      if (dto.items.length) await repo.insert(dto.items.map((i) => ({ equipmentId, serviceId: i.serviceId, runs: i.runs ?? 1 })));
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.LAB_CONTROL,
          entity: 'ServiceAnalyzer',
          entityId: equipmentId,
          oldValue: { services: before.map((b) => ({ serviceId: b.serviceId, runs: b.runs })) },
          newValue: { services: dto.items.map((i) => ({ serviceId: i.serviceId, runs: i.runs ?? 1 })) },
          description: `Analyzer services set: ${equipment.name}`,
          meta,
        },
        manager,
      );
    });
    const all = await this.analyzers();
    const view = all.find((a) => a.id === equipmentId);
    if (!view) throw new NotFoundException('Uskuna topilmadi');
    return view;
  }

  async counts(equipmentId: string, query: ReconciliationQueryDto): Promise<AnalyzerCountView[]> {
    const { from, to } = await this.range(query);
    const rows = await this.dataSource
      .getRepository(AnalyzerCount)
      .createQueryBuilder('c')
      .leftJoin('c.enteredBy', 'eb')
      .addSelect(['eb.id', 'eb.firstName', 'eb.lastName'])
      .leftJoin('c.correctedBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .where('c.equipmentId = :equipmentId', { equipmentId })
      .andWhere('c.day BETWEEN :from AND :to', { from, to })
      .orderBy('c.day', 'DESC')
      .getMany();
    return rows.map(presentCount);
  }

  /** The laborant's end-of-day entry. The start defaults to the previous entry's end. */
  async addCount(equipmentId: string, dto: AnalyzerCountDto, user: AuthUser, meta: RequestMeta): Promise<ReconciliationRow> {
    const s = await this.settings.getAll();
    const today = dateInTz(s.timezone);
    const earliest = dateInTz(s.timezone, new Date(Date.now() - COUNT_BACKFILL_DAYS * 86_400_000));
    if (dto.day > today) throw new BadRequestException('Kelgusi kun uchun hisoblagich kiritib bo‘lmaydi');
    if (dto.day < earliest) throw new BadRequestException(`${COUNT_BACKFILL_DAYS} kundan eski kun uchun kiritib bo‘lmaydi`);
    const id = await this.dataSource.transaction(async (manager) => {
      const equipment = await manager.getRepository(Equipment).findOne({ where: { id: equipmentId }, lock: { mode: 'pessimistic_write' } });
      if (!equipment) throw new NotFoundException('Uskuna topilmadi');
      const repo = manager.getRepository(AnalyzerCount);
      if (await repo.exists({ where: { equipmentId, day: dto.day } })) {
        throw new ConflictException({ code: 'COUNT_EXISTS', message: 'Bu kun uchun hisoblagich allaqachon kiritilgan — tuzatish uchun tahrirlang' });
      }
      const previous = await this.previousEnd(manager, equipmentId, dto.day);
      const readingStart = dto.readingStart ?? previous;
      if (readingStart === null || readingStart === undefined) {
        throw new BadRequestException({ code: 'START_REQUIRED', message: 'Birinchi yozuv: kun boshidagi hisoblagich ko‘rsatkichini ham kiriting' });
      }
      const entry = { readingStart, readingEnd: dto.readingEnd, qcRuns: dto.qcRuns ?? 0, repeatRuns: dto.repeatRuns ?? 0 };
      const error = counterEntryError(entry);
      if (error) throw new BadRequestException({ code: error, message: ERROR_TEXT[error] });
      const saved = await repo.save(repo.create({ equipmentId, day: dto.day, ...entry, note: dto.note ?? null, enteredById: user.id }));
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.CREATE,
          module: AUDIT_MODULES.LAB_CONTROL,
          entity: 'AnalyzerCount',
          entityId: saved.id,
          newValue: { equipment: equipment.name, day: dto.day, ...entry },
          description: `Analyzer counter entered: ${equipment.name}, ${dto.day}`,
          meta,
        },
        manager,
      );
      return saved.id;
    });
    const row = await this.rowFor(id, s.analyzerGapTolerance);
    if (row.flagged) this.alertGap(row, user);
    return row;
  }

  /** A correction always needs a reason and alerts the security chat (the old values stay in the audit log). */
  async correctCount(id: string, dto: CorrectAnalyzerCountDto, user: AuthUser, meta: RequestMeta): Promise<ReconciliationRow> {
    const s = await this.settings.getAll();
    const entry = { readingStart: dto.readingStart, readingEnd: dto.readingEnd, qcRuns: dto.qcRuns, repeatRuns: dto.repeatRuns };
    const error = counterEntryError(entry);
    if (error) throw new BadRequestException({ code: error, message: ERROR_TEXT[error] });
    const before = await this.dataSource.transaction(async (manager) => {
      const count = await manager.getRepository(AnalyzerCount).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!count) throw new NotFoundException('Yozuv topilmadi');
      if (count.enteredById !== user.id && !hasAnyPermission(user, ['CONTROL_REPORTS_VIEW'])) {
        throw new ForbiddenException('Boshqa xodimning yozuvini faqat nazorat hisobotiga ruxsati borlar tuzatadi');
      }
      const old = { readingStart: count.readingStart, readingEnd: count.readingEnd, qcRuns: count.qcRuns, repeatRuns: count.repeatRuns, note: count.note };
      await manager.getRepository(AnalyzerCount).update(id, { ...entry, note: dto.note ?? null, correctedAt: new Date(), correctedById: user.id, correctionReason: dto.reason });
      const equipment = await manager.getRepository(Equipment).findOne({ where: { id: count.equipmentId }, select: { id: true, name: true } });
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.LAB_CONTROL,
          entity: 'AnalyzerCount',
          entityId: id,
          oldValue: old,
          newValue: { ...entry, note: dto.note ?? null, reason: dto.reason },
          description: `Analyzer counter corrected: ${equipment?.name ?? ''}, ${count.day}`,
          meta,
        },
        manager,
      );
      return { ...old, day: count.day, equipment: equipment?.name ?? '' };
    });
    const row = await this.rowFor(id, s.analyzerGapTolerance);
    this.alerts.notify(
      'COUNT_CORRECTED',
      [
        { label: 'Analizator', value: before.equipment },
        { label: 'Kun', value: before.day },
        { label: 'Hisoblagich', value: `${before.readingStart}–${before.readingEnd} → ${entry.readingStart}–${entry.readingEnd}` },
        { label: 'Nazorat/takror', value: `${before.qcRuns}/${before.repeatRuns} → ${entry.qcRuns}/${entry.repeatRuns}` },
        { label: 'Ro‘yxatdan o‘tmagan', value: row.gap !== undefined && row.gap > 0 ? row.gap : null },
        { label: 'Sabab', value: dto.reason },
      ],
      user,
    );
    return row;
  }

  /** Per analyzer and day: counter runs vs registered tests. Days with registered tests and no entry are listed too. */
  async reconciliation(query: ReconciliationQueryDto): Promise<ReconciliationReport> {
    const s = await this.settings.getAll();
    const { from, to } = await this.range(query);
    const tolerance = s.analyzerGapTolerance;
    const equipmentFilter = query.equipmentId ? [query.equipmentId] : null;
    const counts = await this.dataSource
      .getRepository(AnalyzerCount)
      .createQueryBuilder('c')
      .innerJoinAndSelect('c.equipment', 'e')
      .leftJoin('c.enteredBy', 'eb')
      .addSelect(['eb.id', 'eb.firstName', 'eb.lastName'])
      .leftJoin('c.correctedBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .where('c.day BETWEEN :from AND :to', { from, to })
      .andWhere(equipmentFilter ? 'c.equipmentId IN (:...ids)' : 'TRUE', { ids: equipmentFilter })
      .getMany();
    const registered = await this.registered(from, to, equipmentFilter);
    const previous = await this.previousEnds(counts);
    const names = new Map<string, string>();
    for (const c of counts) names.set(c.equipmentId, c.equipment!.name);
    const missingNames = [...new Set(registered.map((r) => r.equipmentId))].filter((id) => !names.has(id));
    if (missingNames.length) {
      for (const e of await this.dataSource.getRepository(Equipment).find({ where: { id: In(missingNames) }, select: { id: true, name: true } })) names.set(e.id, e.name);
    }
    const key = (equipmentId: string, day: string) => `${equipmentId}|${day}`;
    const reg = new Map(registered.map((r) => [key(r.equipmentId, r.day), r]));
    const rows: ReconciliationRow[] = [];
    for (const c of counts) {
      const r = reg.get(key(c.equipmentId, c.day));
      reg.delete(key(c.equipmentId, c.day));
      const day = analyzerDay(c, previous.get(c.id) ?? null, r?.registered ?? 0, r?.unpaid ?? 0, tolerance);
      rows.push({ equipmentId: c.equipmentId, equipmentName: names.get(c.equipmentId) ?? '', day: c.day, missingEntry: false, count: presentCount(c), ...day });
    }
    // a day before the analyzer's first counter entry is not "missing": counting had not started yet
    const firsts = new Map(
      (await this.dataSource.query<{ equipment_id: string; first: string }[]>(
        `SELECT equipment_id, to_char(min(day), 'YYYY-MM-DD') AS first FROM analyzer_counts GROUP BY equipment_id`,
      )).map((f) => [f.equipment_id, f.first]),
    );
    for (const r of reg.values()) {
      const first = firsts.get(r.equipmentId);
      if (!first || r.day < first) continue;
      rows.push({ equipmentId: r.equipmentId, equipmentName: names.get(r.equipmentId) ?? '', day: r.day, missingEntry: true, count: null, registered: r.registered, unpaid: r.unpaid });
    }
    rows.sort((a, b) => (a.day === b.day ? a.equipmentName.localeCompare(b.equipmentName) : a.day < b.day ? 1 : -1));
    const sum = (f: (r: ReconciliationRow) => number) => rows.reduce((acc, r) => acc + f(r), 0);
    return {
      dateFrom: from,
      dateTo: to,
      tolerance,
      rows,
      totals: {
        runs: sum((r) => r.runs ?? 0),
        patientRuns: sum((r) => r.patientRuns ?? 0),
        registered: sum((r) => r.registered),
        unpaid: sum((r) => r.unpaid),
        unregistered: sum((r) => Math.max(0, r.gap ?? 0)),
        missingBefore: sum((r) => r.missingBefore ?? 0),
        flaggedDays: rows.filter((r) => r.flagged).length,
        missingEntries: rows.filter((r) => r.missingEntry).length,
      },
    };
  }

  // ---------- helpers ----------

  private async range(query: { dateFrom?: string; dateTo?: string }): Promise<{ from: string; to: string }> {
    const tz = await this.settings.getTimezone();
    const to = query.dateTo ?? dateInTz(tz);
    const from = query.dateFrom ?? `${to.slice(0, 8)}01`;
    if (from > to) throw new BadRequestException('dateFrom dateTo dan keyin bo‘lmasligi kerak');
    if (daysBetween(from, to, 367).length > 366) throw new BadRequestException('Davr 1 yildan oshmasin');
    return { from, to };
  }

  private async previousEnd(manager: { query: DataSource['query'] }, equipmentId: string, day: string): Promise<number | null> {
    const [row] = await manager.query(`SELECT reading_end FROM analyzer_counts WHERE equipment_id = $1 AND day < $2 ORDER BY day DESC LIMIT 1`, [equipmentId, day]);
    return row ? Number(row.reading_end) : null;
  }

  /** Previous entry's end for each count, one query. */
  private async previousEnds(counts: AnalyzerCount[]): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (!counts.length) return map;
    const rows = await this.dataSource.query<{ id: string; prev: string | null }[]>(
      `SELECT c.id, (SELECT p.reading_end FROM analyzer_counts p WHERE p.equipment_id = c.equipment_id AND p.day < c.day ORDER BY p.day DESC LIMIT 1) AS prev
         FROM analyzer_counts c WHERE c.id = ANY($1::uuid[])`,
      [counts.map((c) => c.id)],
    );
    for (const r of rows) if (r.prev !== null) map.set(r.id, Number(r.prev));
    return map;
  }

  /** Registered (and unpaid) test runs per analyzer and day. Site samples are never "unpaid": their act carries no payment. */
  async registered(from: string, to: string, equipmentIds: string[] | null): Promise<{ equipmentId: string; day: string; registered: number; unpaid: number }[]> {
    const rows = await this.dataSource.query<{ equipment_id: string; day: string; registered: string; unpaid: string }[]>(
      `SELECT equipment_id, day, sum(registered) AS registered, sum(unpaid) AS unpaid FROM (
       SELECT sa.equipment_id, to_char(t.queue_date, 'YYYY-MM-DD') AS day,
              sum(sa.runs * ${LINE_QTY_SQL}) AS registered,
              coalesce(sum(sa.runs * ${LINE_QTY_SQL}) FILTER (WHERE NOT ${PAID_TICKET_SQL}), 0) AS unpaid
         ${REGISTERED_FROM_SQL}
         JOIN service_analyzers sa ON sa.service_id = qts.service_id
        WHERE t.queue_date BETWEEN $1 AND $2 ${equipmentIds ? 'AND sa.equipment_id = ANY($3::uuid[])' : ''}
        GROUP BY sa.equipment_id, t.queue_date
       UNION ALL
       SELECT sa.equipment_id, to_char(ps.day, 'YYYY-MM-DD'), sum(sa.runs * ps.quantity), 0
         ${SITE_TESTS_FROM_SQL}
         JOIN service_analyzers sa ON sa.service_id = ps.service_id
        WHERE ps.day BETWEEN $1 AND $2 ${equipmentIds ? 'AND sa.equipment_id = ANY($3::uuid[])' : ''}
        GROUP BY sa.equipment_id, ps.day
       ) x GROUP BY equipment_id, day`,
      equipmentIds ? [from, to, equipmentIds] : [from, to],
    );
    return rows.map((r) => ({ equipmentId: r.equipment_id, day: r.day, registered: Number(r.registered), unpaid: Number(r.unpaid) }));
  }

  private async rowFor(countId: string, tolerance: number): Promise<ReconciliationRow> {
    const c = await this.dataSource
      .getRepository(AnalyzerCount)
      .findOne({ where: { id: countId }, relations: { equipment: true, enteredBy: true, correctedBy: true } });
    if (!c) throw new NotFoundException('Yozuv topilmadi');
    const [reg] = await this.registered(c.day, c.day, [c.equipmentId]);
    const prev = await this.previousEnd(this.dataSource, c.equipmentId, c.day);
    const day = analyzerDay(c, prev, reg?.registered ?? 0, reg?.unpaid ?? 0, tolerance);
    return { equipmentId: c.equipmentId, equipmentName: c.equipment!.name, day: c.day, missingEntry: false, count: presentCount(c), ...day };
  }

  private alertGap(row: ReconciliationRow, user: AuthUser): void {
    this.alerts.notify(
      'ANALYZER_GAP',
      [
        { label: 'Analizator', value: row.equipmentName },
        { label: 'Kun', value: row.day },
        { label: 'Analizatorda bemor o‘lchovlari', value: row.patientRuns },
        { label: 'Ro‘yxatdan o‘tgan tahlillar', value: row.registered },
        { label: 'Farq (ro‘yxatsiz)', value: row.gap !== undefined && row.gap > 0 ? row.gap : null },
        { label: 'Kunlar orasida yozilmagan o‘lchovlar', value: row.missingBefore || null },
        { label: 'To‘lanmagan', value: row.unpaid || null },
      ],
      user,
    );
  }
}
