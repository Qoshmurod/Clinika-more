import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { currentBranchId } from '../../common/branch-scope/branch-scope';
import { AuditAction, PaymentMethod, PaymentStatus } from '../../common/constants/enums';
import { hasAnyPermission } from '../../common/permissions/effective-permissions';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { roundMoney, sumMoney } from '../../common/utils/money.util';
import { fullName, shortDoctorName } from '../../common/utils/person.util';
import { isUniqueViolation } from '../../common/utils/pg-error.util';
import { dateInTz, dayRangeToUtc, formatDateTime, timeInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { PaymentTransaction } from '../payments/entities/payment-transaction.entity';
import { Payment } from '../payments/entities/payment.entity';
import { SettingsService } from '../settings/settings.service';
import { DayCloseSheetRow, renderDayCloseXlsx } from './day-close-export';
import { computeDayByMethod, DayByMethod, DayClosePaymentLite, ResolvedLine, validateClosureLines } from './domain/closure-lines';
import { CloseDayDto, DAY_RE, DayCloseExportDto, DayCloseQueryDto } from './dto/day-close.dto';
import { DayClosureItem } from './entities/day-closure-item.entity';
import { DayClosure } from './entities/day-closure.entity';

const RECENT_LIMIT = 30;
const CLOSURE_CONSTRAINT = 'uq_day_closures_date';
/** Each branch closes its own days. Changes always run in one branch (BranchScopeGuard), so the scope names it. */
const lockKey = (day: string) => `day-close:${currentBranchId() ?? ''}:${day}`;
const dottedDay = (day: string) => day.split('-').reverse().join('.');

export interface DayClosePayment {
  paymentId: string;
  receiptNumber: string;
  createdAt: Date;
  createdOnDay: boolean;
  patient: { id: string; patientCode: string; fullName: string };
  /** The checkout method — information only; money is counted per movement method in `dayByMethod`. */
  paymentMethod: PaymentMethod;
  status: PaymentStatus;
  totalAmount: number;
  dayByMethod: DayByMethod;
  contract: { id: string; contractNumber: string; organization: string | null } | null;
  /** Created, or got money movements, after the day was closed (spec §4.3, user decision 3). */
  closedAfter: boolean;
  items: { paymentItemId: string; serviceName: string; departmentId: string; departmentName: string; doctorName: string; amount: number }[];
}

export interface DayCloseView {
  date: string;
  closure: DayClosure | null;
  payments: DayClosePayment[];
  recent: DayClosure[];
}

export interface DayCloseFile {
  buffer: Buffer;
  filename: string;
}

/**
 * Day close (spec §4): the cashier confirms the day's CASH line by line, the day gets a closure row, and from then on
 * existing movements / payments of that day are locked (`assertOpen`). New movements stay allowed (`closedAfter`).
 * Card / transfer / contract money is not listed here. Confirmed cash is shown as CARD on the Reports page and in its
 * exports (domain/cash-confirmation.ts); the dashboard and the payments list keep the real method.
 */
@Injectable()
export class DayCloseService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Called by edit / delete / cancel of a payment with its created day and all movement days. Takes the same advisory
   * lock as `close` (sorted, so two editors never deadlock), so a close and an edit of the same day are serialized:
   * either the edit commits first and the close sees it, or the close commits first and the edit gets `409 DAY_CLOSED`.
   */
  async assertOpen(manager: EntityManager, dates: string[]): Promise<void> {
    const days = [...new Set(dates)].sort();
    if (!days.length) return;
    await this.lockDays(manager, days);
    const closed = await manager.getRepository(DayClosure).find({ where: { date: In(days) }, select: { date: true }, order: { date: 'ASC' } });
    if (closed.length) {
      throw new ConflictException({
        code: 'DAY_CLOSED',
        message: `${dottedDay(closed[0].date)} kuni yopilgan. O‘zgartirish uchun kunni qayta ochish kerak (super admin yoki ruxsat berilgan xodim)`,
      });
    }
  }

  /** Read-only twin of `assertOpen` for the UI (ruling R4): is any of these days closed? No lock — information only. */
  async anyClosed(manager: EntityManager, branchId: string, dates: string[]): Promise<boolean> {
    const days = [...new Set(dates)];
    if (!days.length) return false;
    return manager.getRepository(DayClosure).exists({ where: { branchId, date: In(days) } });
  }

  async list(query: DayCloseQueryDto): Promise<DayCloseView> {
    const tz = await this.settings.getTimezone();
    const date = query.date ?? dateInTz(tz);
    this.assertDay(date);
    const manager = this.dataSource.manager;
    let closure = await this.findClosure(manager, date);
    const day = await this.loadDay(manager, date, tz, closure?.id ?? null);
    if (day.reopened) closure = null; // reopened between findClosure and the snapshot read: show the open day
    let payments = day.payments;
    if (query.method) payments = payments.filter((p) => p.dayByMethod[query.method!] !== undefined);
    if (query.departmentId) payments = payments.filter((p) => p.items.some((i) => i.departmentId === query.departmentId));
    if (query.contractId) payments = payments.filter((p) => p.contract?.id === query.contractId);
    const recent = await manager
      .getRepository(DayClosure)
      .createQueryBuilder('dc')
      .leftJoin('dc.closedBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .orderBy('dc.date', 'DESC')
      .take(RECENT_LIMIT)
      .getMany();
    return { date, closure, payments, recent };
  }

  async close(dto: CloseDayDto, user: AuthUser, meta: RequestMeta): Promise<DayClosure> {
    const tz = await this.settings.getTimezone();
    this.assertClosable(dto.date, tz);
    try {
      await this.dataSource.transaction(async (manager) => {
        await this.lockDays(manager, [dto.date]);
        if (await manager.getRepository(DayClosure).exists({ where: { date: dto.date } })) throw this.alreadyClosed(dto.date);
        const day = await this.readDay(manager, dto.date, tz);
        const lines = validateClosureLines(day.payments.map(toLite), dto.items);
        const byMethod = Object.fromEntries(Object.values(PaymentMethod).map((m) => [m, 0])) as Record<PaymentMethod, number>;
        for (const line of lines) byMethod[line.method] = roundMoney(byMethod[line.method] + line.amount);
        const total = sumMoney(lines.map((l) => l.amount));
        const paymentsCount = new Set(lines.map((l) => l.paymentId)).size;
        // Snapshot of what this close saw (committed data, under the day lock) → exact `closedAfter` later
        const inserted = await manager
          .createQueryBuilder()
          .insert()
          .into(DayClosure)
          .values({
            date: dto.date,
            total,
            paymentsCount,
            byMethod,
            note: dto.note ?? null,
            closedById: user.id,
            closedAt: () => 'clock_timestamp()',
            snapshotPaymentIds: day.payments.map((p) => p.paymentId),
            snapshotTxIds: [...day.txIds.values()].flat(),
          })
          .returning(['id'])
          .execute();
        const closureId = (inserted.identifiers[0] as { id: string }).id;
        await manager.getRepository(DayClosureItem).insert(lines.map((l) => ({ ...l, closureId })));
        await this.audit.log(
          {
            userId: user.id,
            action: AuditAction.DAY_CLOSE,
            module: AUDIT_MODULES.DAY_CLOSE,
            entity: 'DayClosure',
            entityId: closureId,
            newValue: { date: dto.date, total, paymentsCount, byMethod, lines: lines.length, note: dto.note ?? null },
            description: `Day ${dto.date} closed: ${total} UZS (${paymentsCount} payments)`,
            meta,
          },
          manager,
        );
      });
    } catch (error) {
      if (isUniqueViolation(error, CLOSURE_CONSTRAINT)) throw this.alreadyClosed(dto.date);
      throw error;
    }
    return (await this.findClosure(this.dataSource.manager, dto.date))!;
  }

  /**
   * Excel of a day. A closed day is printed from its STORED lines and totals (`dto.items` is ignored), so the file
   * always equals the closure even after later movements (refund, top-up) changed the day's net. An open day prints
   * the selected lines, validated like `close`.
   */
  async export(dto: DayCloseExportDto, user: AuthUser, meta: RequestMeta): Promise<DayCloseFile> {
    const settings = await this.settings.getAll();
    const tz = settings.timezone;
    this.assertClosable(dto.date, tz);
    const manager = this.dataSource.manager;
    const closure = await this.findClosure(manager, dto.date);
    let lines: ResolvedLine[];
    let byId: Map<string, DayPaymentRow>;
    if (closure) {
      const stored = closure.items ?? [];
      byId = new Map((await this.readPayments(manager, [...new Set(stored.map((i) => i.paymentId))], dto.date, tz, true)).map((p) => [p.paymentId, p]));
      lines = [...stored].sort((a, b) => compareLines(a, b, byId));
    } else {
      const day = await this.readDay(manager, dto.date, tz);
      lines = validateClosureLines(day.payments.map(toLite), dto.items);
      byId = new Map(day.payments.map((p) => [p.paymentId, p]));
    }
    const rows: DayCloseSheetRow[] = lines.map((l) => sheetRow(l, byId.get(l.paymentId)!, tz));
    const status = closure
      ? `Yopilgan: ${formatDateTime(closure.closedAt, tz)} · ${fullName(closure.closedBy)}`
      : `Qoralama (kun yopilmagan) · ${formatDateTime(new Date(), tz)}`;
    const buffer = await renderDayCloseXlsx({
      hospitalName: settings.hospitalName,
      day: dottedDay(dto.date),
      status,
      generatedAt: formatDateTime(new Date(), tz),
      rows,
      totals: closure ? { byMethod: closure.byMethod, total: closure.total } : undefined,
    });
    await this.audit.log({
      userId: user.id,
      action: AuditAction.EXPORT,
      module: AUDIT_MODULES.DAY_CLOSE,
      entity: 'DayClosure',
      entityId: closure?.id ?? null,
      newValue: { date: dto.date, closed: !!closure, lines: lines.length, total: closure?.total ?? sumMoney(lines.map((l) => l.amount)) },
      description: `Day ${dto.date} exported (${lines.length} lines)`,
      meta,
    });
    return { buffer, filename: `kun-${dto.date}.xlsx` };
  }

  /** Super admin or a DAY_REOPEN holder the super admin granted it to; the closed lines are kept in the audit row. */
  async reopen(date: string, user: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    if (!hasAnyPermission(user, ['DAY_REOPEN'])) throw new ForbiddenException('Reopening a day needs the DAY_REOPEN permission');
    this.assertDay(date);
    await this.dataSource.transaction(async (manager) => {
      await this.lockDays(manager, [date]);
      const closure = await manager.getRepository(DayClosure).findOne({ where: { date }, relations: { items: true } });
      if (!closure) throw new NotFoundException(`Day ${date} is not closed`);
      await manager.getRepository(DayClosure).delete(closure.id);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.DAY_REOPEN,
          module: AUDIT_MODULES.DAY_CLOSE,
          entity: 'DayClosure',
          entityId: closure.id,
          oldValue: {
            date,
            total: closure.total,
            paymentsCount: closure.paymentsCount,
            byMethod: closure.byMethod,
            note: closure.note,
            closedById: closure.closedById,
            closedAt: closure.closedAt,
            items: (closure.items ?? []).map((i) => ({ paymentId: i.paymentId, paymentItemId: i.paymentItemId, method: i.method, amount: i.amount })),
          },
          description: `Day ${date} reopened`,
          meta,
        },
        manager,
      );
    });
    return { ok: true };
  }

  // ─────────────── internals ───────────────

  private async lockDays(manager: EntityManager, days: string[]): Promise<void> {
    for (const day of [...new Set(days)].sort()) {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockKey(day)]);
    }
  }

  private findClosure(manager: EntityManager, date: string): Promise<DayClosure | null> {
    return manager
      .getRepository(DayClosure)
      .createQueryBuilder('dc')
      .leftJoin('dc.closedBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .leftJoinAndSelect('dc.items', 'it')
      .where('dc.date = :date', { date })
      .orderBy('it.id', 'ASC')
      .getOne();
  }

  /** Payments of the day with `closedAfter` against the closure's snapshot (what the close saw under the day lock). */
  async loadDay(
    manager: EntityManager,
    date: string,
    tz: string,
    closureId: string | null,
  ): Promise<{ payments: DayClosePayment[]; reopened: boolean }> {
    const day = await this.readDay(manager, date, tz);
    if (!closureId) return { payments: day.payments.map((p) => ({ ...p, closedAfter: false })), reopened: false };
    const snapshot = await manager
      .getRepository(DayClosure)
      .createQueryBuilder('dc')
      .select('dc.id')
      .addSelect(['dc.snapshotPaymentIds', 'dc.snapshotTxIds'])
      .where('dc.id = :closureId', { closureId })
      .getOne();
    // The closure was reopened (deleted) after findClosure: this is the open-day view, not an error.
    if (!snapshot) return { payments: day.payments.map((p) => ({ ...p, closedAfter: false })), reopened: true };
    const seenPayments = new Set(snapshot.snapshotPaymentIds);
    const seenTxs = new Set(snapshot.snapshotTxIds);
    const payments = day.payments.map((p) => ({
      ...p,
      closedAfter: !seenPayments.has(p.paymentId) || (day.txIds.get(p.paymentId) ?? []).some((id) => !seenTxs.has(id)),
    }));
    return { payments, reopened: false };
  }

  /**
   * The day's CASH (owner decision 2026-11-11): payments not deleted with a cash movement on the day, plus CASH payments
   * created on the day without any money yet (confirmed with 0). Other methods are not listed.
   */
  private async readDay(manager: EntityManager, date: string, tz: string): Promise<{ payments: DayPaymentRow[]; txIds: Map<string, string[]> }> {
    const range = dayRangeToUtc(tz, date, date);
    const ids = (
      await manager.query<{ id: string }[]>(
        `SELECT p.id FROM payments p
         WHERE p.deleted_at IS NULL
           AND (EXISTS (SELECT 1 FROM payment_transactions t
                         WHERE t.payment_id = p.id AND t.method = $3 AND t.created_at >= $1 AND t.created_at < $2)
             OR (p.method = $3 AND p.created_at >= $1 AND p.created_at < $2
                 AND NOT EXISTS (SELECT 1 FROM payment_transactions t
                                  WHERE t.payment_id = p.id AND t.created_at >= $1 AND t.created_at < $2)))`,
        [range.from, range.to, PaymentMethod.CASH],
      )
    ).map((r) => r.id);
    if (!ids.length) return { payments: [], txIds: new Map() };
    const txs = await manager
      .getRepository(PaymentTransaction)
      .createQueryBuilder('t')
      .where('t.paymentId IN (:...ids) AND t.method = :cash AND t.createdAt >= :from AND t.createdAt < :to', {
        ids,
        cash: PaymentMethod.CASH,
        from: range.from,
        to: range.to,
      })
      .getMany();
    const txsOf = new Map<string, PaymentTransaction[]>();
    for (const tx of txs) txsOf.set(tx.paymentId, [...(txsOf.get(tx.paymentId) ?? []), tx]);
    const payments = await this.readPayments(manager, ids, date, tz, false, txsOf);
    return { payments, txIds: new Map([...txsOf].map(([id, list]) => [id, list.map((t) => t.id)])) };
  }

  /** Rows for the given payments; `dayTxs` (the day's movements per payment) drive `dayByMethod`. */
  private async readPayments(
    manager: EntityManager,
    ids: string[],
    date: string,
    tz: string,
    withDeleted: boolean,
    dayTxs: Map<string, PaymentTransaction[]> = new Map(),
  ): Promise<DayPaymentRow[]> {
    if (!ids.length) return [];
    const qb = manager
      .getRepository(Payment)
      .createQueryBuilder('pay')
      .leftJoin('pay.patient', 'p')
      .addSelect(['p.id', 'p.patientCode', 'p.firstName', 'p.lastName', 'p.middleName'])
      .leftJoinAndSelect('pay.items', 'i')
      .leftJoinAndSelect('i.department', 'dep')
      .leftJoinAndSelect('i.doctor', 'doc')
      .leftJoin('doc.user', 'du')
      .addSelect(['du.id', 'du.firstName', 'du.lastName'])
      .leftJoinAndSelect('pay.contract', 'c')
      .where('pay.id IN (:...ids)', { ids })
      .orderBy('pay.createdAt', 'ASC')
      .addOrderBy('pay.id', 'ASC')
      .addOrderBy('i.id', 'ASC');
    if (withDeleted) qb.withDeleted();
    const payments = await qb.getMany();
    return payments.map((p) => {
      const createdOnDay = dateInTz(tz, p.createdAt) === date;
      return {
        paymentId: p.id,
        receiptNumber: p.receiptNumber,
        createdAt: p.createdAt,
        createdOnDay,
        patient: { id: p.patientId, patientCode: p.patient?.patientCode ?? '', fullName: fullName(p.patient) },
        paymentMethod: p.method,
        status: p.status,
        totalAmount: p.totalAmount,
        dayByMethod: computeDayByMethod(dayTxs.get(p.id) ?? [], createdOnDay, p.method),
        contract: p.contract ? { id: p.contract.id, contractNumber: p.contract.contractNumber, organization: p.contract.organization } : null,
        items: p.items.map((i) => ({
          paymentItemId: i.id,
          serviceName: i.serviceName,
          departmentId: i.departmentId,
          departmentName: i.department?.name ?? '',
          doctorName: shortDoctorName(i.doctor?.user),
          amount: i.amount,
        })),
      };
    });
  }

  private assertDay(date: string): void {
    const valid = DAY_RE.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
    if (!valid) throw new BadRequestException(`Invalid date ${date} (YYYY-MM-DD)`);
  }

  /** A real day that is today or earlier in the clinic's time zone. */
  private assertClosable(date: string, tz: string): void {
    this.assertDay(date);
    if (date > dateInTz(tz)) throw new BadRequestException('A future day cannot be closed');
  }

  private alreadyClosed(date: string): ConflictException {
    return new ConflictException({ code: 'DAY_ALREADY_CLOSED', message: `${dottedDay(date)} kuni allaqachon yopilgan` });
  }
}

/** A day payment before the closure snapshot decides `closedAfter`. */
type DayPaymentRow = Omit<DayClosePayment, 'closedAfter'>;

const METHOD_ORDER = Object.values(PaymentMethod);

/** Excel order of stored lines: payment time, then receipt, method, and label. */
const compareLines = (
  a: Pick<ResolvedLine, 'paymentId' | 'method' | 'label'>,
  b: Pick<ResolvedLine, 'paymentId' | 'method' | 'label'>,
  byId: Map<string, DayPaymentRow>,
): number => {
  const pa = byId.get(a.paymentId);
  const pb = byId.get(b.paymentId);
  return (
    (pa?.createdAt.getTime() ?? 0) - (pb?.createdAt.getTime() ?? 0) ||
    (pa?.receiptNumber ?? '').localeCompare(pb?.receiptNumber ?? '') ||
    METHOD_ORDER.indexOf(a.method) - METHOD_ORDER.indexOf(b.method) ||
    a.label.localeCompare(b.label)
  );
};

const toLite = (p: DayPaymentRow): DayClosePaymentLite => ({
  paymentId: p.paymentId,
  dayByMethod: p.dayByMethod,
  items: p.items.map((i) => ({ paymentItemId: i.paymentItemId, label: i.serviceName })),
});

const sheetRow = (line: Pick<ResolvedLine, 'paymentItemId' | 'label' | 'method' | 'amount'>, p: DayPaymentRow, tz: string): DayCloseSheetRow => {
  const item = line.paymentItemId ? p.items.find((i) => i.paymentItemId === line.paymentItemId) : null;
  const departments = item ? [item.departmentName] : [...new Set(p.items.map((i) => i.departmentName))];
  return {
    receipt: p.receiptNumber,
    time: p.createdOnDay ? timeInTz(tz, p.createdAt) : formatDateTime(p.createdAt, tz),
    patient: p.patient.fullName,
    service: line.label,
    department: departments.join(', '),
    method: line.method,
    contract: p.contract ? [p.contract.contractNumber, p.contract.organization].filter(Boolean).join(' · ') : '',
    amount: line.amount,
  };
};
