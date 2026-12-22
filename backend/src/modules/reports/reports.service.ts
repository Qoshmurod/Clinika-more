import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { runInBranch } from '../../common/branch-scope/branch-scope';
import { KioskRequestStatus, PaymentMethod, PaymentStatus, QueueStatus, ReportPeriod, UserStatus } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { resolveSort } from '../../common/dto/pagination-query.dto';
import { roundMoney } from '../../common/utils/money.util';
import { PaymentScope, scopeShareSql, scopeVisibleSql } from '../../common/permissions/payment-scope';
import { reportMethodSql } from '../day-close/domain/cash-confirmation';
import { dateInTz, dayRangeToUtc, UtcRange } from '../../common/utils/time.util';
import { BranchDirectory } from '../branches/branch-directory.service';
import { PaymentQueryDto } from '../payments/dto/payment.dto';
import { Payment } from '../payments/entities/payment.entity';
import { PaymentsService } from '../payments/payments.service';
import { QueueTicket } from '../queues/entities/queue-ticket.entity';
import { presentTicket, ticketQuery } from '../queues/queue.presenter';
import { SettingsService } from '../settings/settings.service';
import { MonthCompareQueryDto, QueueReportQueryDto, RevenueQueryDto, StatsQueryDto } from './dto/report.dto';
import { changePercent, monthWindows } from './domain/month-compare';
import {
  BranchStat,
  CompareMetrics,
  CompareRow,
  DashboardStats,
  DepartmentStat,
  DoctorStat,
  MonthComparison,
  PaymentMethodStat,
  QueueSummary,
  RevenuePoint,
  RevenueSummary,
  ServiceStat,
} from './reports.types';

interface PeriodSpec {
  unit: 'day' | 'week' | 'month' | 'year';
  step: string;
  format: string;
  defaultSpanDays: number;
}

const PERIODS: Record<ReportPeriod, PeriodSpec> = {
  [ReportPeriod.DAILY]: { unit: 'day', step: '1 day', format: 'YYYY-MM-DD', defaultSpanDays: 29 },
  [ReportPeriod.WEEKLY]: { unit: 'week', step: '1 week', format: 'IYYY-"W"IW', defaultSpanDays: 7 * 11 },
  [ReportPeriod.MONTHLY]: { unit: 'month', step: '1 month', format: 'YYYY-MM', defaultSpanDays: 365 },
  [ReportPeriod.YEARLY]: { unit: 'year', step: '1 year', format: 'YYYY', defaultSpanDays: 365 * 4 },
};

/** Payments that count as rendered services (not cancelled / fully refunded). */
const BILLABLE_EXCLUDED = [PaymentStatus.CANCELLED, PaymentStatus.REFUNDED];
const TOP_SERVICES_LIMIT = 10;
const MAX_SERIES_POINTS = 400;

const num = (v: unknown): number => roundMoney(Number(v ?? 0));
const SIGNED_AMOUNT = `CASE WHEN tx.type = 'PAYMENT' THEN tx.amount ELSE -tx.amount END`;

const shiftDays = (day: string, days: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

@Injectable()
export class ReportsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
    private readonly payments: PaymentsService,
    private readonly branches: BranchDirectory,
  ) {}

  private async tz(): Promise<string> {
    return this.settings.getTimezone();
  }

  // ─────────────── Revenue ───────────────

  /**
   * @param closedCashAsCard Reports page: cash confirmed by its day close is counted as CARD (cash-confirmation.ts).
   *                         The dashboard leaves it off and shows the real methods.
   */
  async revenueSeries(query: RevenueQueryDto, closedCashAsCard = false, scope: PaymentScope = null): Promise<RevenuePoint[]> {
    const tz = await this.tz();
    const spec = PERIODS[query.period];
    const today = dateInTz(tz);
    const to = query.dateTo?.slice(0, 10) ?? today;
    let from = query.dateFrom?.slice(0, 10) ?? shiftDays(to, -spec.defaultSpanDays);
    if (query.period === ReportPeriod.DAILY && (Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_SERIES_POINTS) {
      from = shiftDays(to, -MAX_SERIES_POINTS);
    }
    const range = dayRangeToUtc(tz, from, to);
    const rows: { period: string; method: PaymentMethod | null; amount: string; count: string }[] = await this.dataSource.query(
      `WITH buckets AS (
         SELECT generate_series(date_trunc($1, $2::timestamp), date_trunc($1, $3::timestamp), $4::interval) AS b
       ), tx AS (
         SELECT date_trunc($1, t.created_at AT TIME ZONE $5) AS b,
                ${closedCashAsCard ? reportMethodSql('t', '$5') : 't.method::text'} AS method, t.type, t.amount * ${scopeShareSql('p', '$9')} AS amount, t.payment_id
         FROM payment_transactions t
         JOIN payments p ON p.id = t.payment_id AND p.deleted_at IS NULL
         WHERE t.created_at >= $6 AND t.created_at < $7 AND ${scopeVisibleSql('p', '$9')}
       )
       SELECT to_char(buckets.b, $8) AS period, tx.method,
              COALESCE(SUM(${SIGNED_AMOUNT}), 0) AS amount,
              COUNT(DISTINCT tx.payment_id) FILTER (WHERE tx.type = 'PAYMENT') AS count
       FROM buckets LEFT JOIN tx ON tx.b = buckets.b
       GROUP BY buckets.b, tx.method
       ORDER BY buckets.b`,
      [spec.unit, from, to, spec.step, tz, range.from, range.to, spec.format, scope],
    );
    const points = new Map<string, RevenuePoint>();
    for (const r of rows) {
      const p = points.get(r.period) ?? { period: r.period, cash: 0, card: 0, transfer: 0, contract: 0, total: 0, count: 0 };
      const amount = num(r.amount);
      if (r.method === PaymentMethod.CASH) p.cash = roundMoney(p.cash + amount);
      if (r.method === PaymentMethod.CARD) p.card = roundMoney(p.card + amount);
      if (r.method === PaymentMethod.TRANSFER) p.transfer = roundMoney(p.transfer + amount);
      if (r.method === PaymentMethod.CONTRACT) p.contract = roundMoney(p.contract + amount);
      if (r.method) {
        p.total = roundMoney(p.total + amount);
        p.count += Number(r.count);
      }
      points.set(r.period, p);
    }
    return [...points.values()];
  }

  /**
   * Cash-flow summary of transactions in [from, to) (optionally restricted to a payment id subquery).
   * `closedCashAsCard` — Reports page: cash confirmed by its day close is counted as CARD (cash-confirmation.ts).
   */
  async revenueSummary(
    range: UtcRange,
    paymentFilterSql?: { sql: string; params: unknown[] },
    closedCashAsCard = false,
    scope: PaymentScope = null,
  ): Promise<RevenueSummary> {
    const params: unknown[] = [range.from ?? null, range.to ?? null, await this.tz()];
    let extra = '';
    if (paymentFilterSql) {
      extra = ` AND tx.payment_id IN (${paymentFilterSql.sql.replace(/\$(\d+)/g, (_m, n: string) => `$${Number(n) + 3}`)})`;
      params.push(...paymentFilterSql.params);
    }
    params.push(scope);
    const sp = `$${params.length}`;
    const rows: { method: PaymentMethod; net: string; refunded: string }[] = await this.dataSource.query(
      `SELECT ${closedCashAsCard ? reportMethodSql('tx', '$3') : 'tx.method::text'} AS method,
              COALESCE(SUM((${SIGNED_AMOUNT}) * ${scopeShareSql('p', sp)}), 0) AS net,
              COALESCE(SUM(tx.amount * ${scopeShareSql('p', sp)}) FILTER (WHERE tx.type = 'REFUND'), 0) AS refunded
       FROM payment_transactions tx
       JOIN payments p ON p.id = tx.payment_id AND p.deleted_at IS NULL
       WHERE ($1::timestamptz IS NULL OR tx.created_at >= $1) AND ($2::timestamptz IS NULL OR tx.created_at < $2)
         AND $3::text IS NOT NULL${extra} AND ${scopeVisibleSql('p', sp)}
       GROUP BY 1`,
      params,
    );
    const paymentParams: unknown[] = [range.from ?? null, range.to ?? null, BILLABLE_EXCLUDED];
    let paymentExtra = '';
    if (paymentFilterSql) {
      paymentExtra = ` AND p.id IN (${paymentFilterSql.sql.replace(/\$(\d+)/g, (_m, n: string) => `$${Number(n) + 3}`)})`;
      paymentParams.push(...paymentFilterSql.params);
    }
    paymentParams.push(scope);
    const psp = `$${paymentParams.length}`;
    const [counts]: { count: string; debt: string }[] = await this.dataSource.query(
      `SELECT COUNT(*) FILTER (WHERE p.status <> 'CANCELLED') AS count,
              COALESCE(SUM(p.remaining_amount * ${scopeShareSql('p', psp)}) FILTER (WHERE NOT (p.status = ANY($3::payment_status[]))), 0) AS debt
       FROM payments p
       WHERE p.deleted_at IS NULL
         AND ($1::timestamptz IS NULL OR p.created_at >= $1) AND ($2::timestamptz IS NULL OR p.created_at < $2)${paymentExtra} AND ${scopeVisibleSql('p', psp)}`,
      paymentParams,
    );
    const summary: RevenueSummary = {
      cash: 0, card: 0, transfer: 0, contract: 0, total: 0, refunded: 0, count: Number(counts.count), debt: num(counts.debt),
    };
    for (const r of rows) {
      const net = num(r.net);
      if (r.method === PaymentMethod.CASH) summary.cash = roundMoney(summary.cash + net);
      if (r.method === PaymentMethod.CARD) summary.card = roundMoney(summary.card + net);
      if (r.method === PaymentMethod.TRANSFER) summary.transfer = roundMoney(summary.transfer + net);
      if (r.method === PaymentMethod.CONTRACT) summary.contract = roundMoney(summary.contract + net);
      summary.total = roundMoney(summary.total + net);
      summary.refunded = roundMoney(summary.refunded + num(r.refunded));
    }
    return summary;
  }

  // ─────────────── Branches ───────────────

  /** Every branch side by side, closed ones included; each is counted in its own scope. */
  async branchStats(query: StatsQueryDto, scope: PaymentScope = null): Promise<BranchStat[]> {
    const range = dayRangeToUtc(await this.tz(), query.dateFrom, query.dateTo);
    const stats: BranchStat[] = [];
    for (const b of await this.branches.all()) {
      await runInBranch(b.id, async () => {
        const revenue = await this.revenueSummary(range, undefined, true, scope);
        const [row] = await this.dataSource.query<{ patients: number; visits: number }[]>(
          `SELECT (SELECT count(*)::int FROM patients
                    WHERE ($1::timestamptz IS NULL OR created_at >= $1) AND ($2::timestamptz IS NULL OR created_at < $2)) AS patients,
                  (SELECT count(*)::int FROM queue_tickets
                    WHERE status = 'COMPLETED' AND ($1::timestamptz IS NULL OR completed_at >= $1) AND ($2::timestamptz IS NULL OR completed_at < $2)) AS visits`,
          [range.from ?? null, range.to ?? null],
        );
        stats.push({ branchId: b.id, code: b.code, name: b.name, isActive: b.isActive, revenue, newPatients: row.patients, visitsCompleted: row.visits });
      });
    }
    return stats;
  }

  // ─────────────── Payments report ───────────────

  async paymentsReport(query: PaymentQueryDto, scope: PaymentScope = null): Promise<Paginated<Payment>> {
    const list = await this.payments.findAll(query, scope);
    const idsQb = this.dataSource.getRepository(Payment).createQueryBuilder('pay').leftJoin('pay.patient', 'p').select('pay.id');
    await this.payments.applyFilters(idsQb, query, scope);
    const [sql, params] = idsQb.getQueryAndParameters();
    const summary = await this.revenueSummary({}, { sql, params }, true, scope);
    await this.markReportMethod(list.items);
    return paginated(list.items, list.meta.total, list.meta.page, list.meta.limit, { summary });
  }

  /**
   * `reportMethod` of each row (Reports page and its exports): a CASH payment whose cash movements were all confirmed
   * by their day close is shown as CARD; anything else keeps its real method.
   */
  private async markReportMethod(payments: Payment[]): Promise<void> {
    if (!payments.length) return;
    const rows: { payment_id: string }[] = await this.dataSource.query(
      `SELECT c.payment_id
       FROM (SELECT tx.payment_id, ${reportMethodSql('tx', '$2')} AS method
             FROM payment_transactions tx
             WHERE tx.payment_id = ANY($1::uuid[]) AND tx.method = 'CASH') c
       GROUP BY c.payment_id
       HAVING bool_and(c.method = 'CARD')`,
      [payments.map((p) => p.id), await this.tz()],
    );
    const confirmed = new Set(rows.map((r) => r.payment_id));
    for (const p of payments) {
      p.reportMethod = p.method === PaymentMethod.CASH && confirmed.has(p.id) ? PaymentMethod.CARD : p.method;
    }
  }

  // ─────────────── Aggregates ───────────────

  async serviceStats(query: StatsQueryDto, limit?: number, scope: PaymentScope = null): Promise<ServiceStat[]> {
    const range = dayRangeToUtc(await this.tz(), query.dateFrom, query.dateTo);
    const rows: { service_id: string; name: string; code: string; department_name: string; count: string; amount: string }[] =
      await this.dataSource.query(
        `SELECT s.id AS service_id, s.name, s.code, d.name AS department_name,
                COALESCE(SUM(i.quantity), 0) AS count, COALESCE(SUM(i.amount), 0) AS amount
         FROM payment_items i
         JOIN payments p ON p.id = i.payment_id
         JOIN services s ON s.id = i.service_id
         JOIN departments d ON d.id = s.department_id
         WHERE p.deleted_at IS NULL AND NOT (p.status = ANY($1::payment_status[]))
           AND ($2::timestamptz IS NULL OR p.created_at >= $2) AND ($3::timestamptz IS NULL OR p.created_at < $3)
           AND ($4::uuid IS NULL OR s.department_id = $4)
           AND ($5::uuid[] IS NULL OR i.department_id = ANY($5::uuid[]))
         GROUP BY s.id, s.name, s.code, d.name
         ORDER BY count DESC, amount DESC
         ${limit ? `LIMIT ${Number(limit)}` : ''}`,
        [BILLABLE_EXCLUDED, range.from ?? null, range.to ?? null, query.departmentId ?? null, scope],
      );
    return rows.map((r) => ({
      serviceId: r.service_id,
      name: r.name,
      code: r.code,
      departmentName: r.department_name,
      count: Number(r.count),
      amount: num(r.amount),
    }));
  }

  async doctorStats(query: StatsQueryDto, scope: PaymentScope = null): Promise<DoctorStat[]> {
    const tz = await this.tz();
    const range = dayRangeToUtc(tz, query.dateFrom, query.dateTo);
    const rows: {
      doctor_id: string; first_name: string; last_name: string; specialty: string; room_number: string;
      services_count: string; amount: string; patients_served: string;
    }[] = await this.dataSource.query(
      `SELECT doc.id AS doctor_id, u.first_name, u.last_name, doc.specialty, doc.room_number,
              COALESCE(items.cnt, 0) AS services_count, COALESCE(items.amount, 0) AS amount,
              COALESCE(served.cnt, 0) AS patients_served
       FROM doctors doc
       JOIN users u ON u.id = doc.user_id
       LEFT JOIN (
         SELECT i.doctor_id, SUM(i.quantity) AS cnt, SUM(i.amount) AS amount
         FROM payment_items i JOIN payments p ON p.id = i.payment_id
         WHERE p.deleted_at IS NULL AND NOT (p.status = ANY($1::payment_status[]))
           AND ($2::timestamptz IS NULL OR p.created_at >= $2) AND ($3::timestamptz IS NULL OR p.created_at < $3)
           AND ($5::uuid[] IS NULL OR i.department_id = ANY($5::uuid[]))
         GROUP BY i.doctor_id
       ) items ON items.doctor_id = doc.id
       LEFT JOIN (
         SELECT t.doctor_id, COUNT(*) AS cnt FROM queue_tickets t
         WHERE t.status = 'COMPLETED' AND ($5::uuid[] IS NULL OR t.department_id = ANY($5::uuid[]))
           AND ($2::timestamptz IS NULL OR t.completed_at >= $2) AND ($3::timestamptz IS NULL OR t.completed_at < $3)
         GROUP BY t.doctor_id
       ) served ON served.doctor_id = doc.id
       WHERE ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM doctor_services ds JOIN services s ON s.id = ds.service_id WHERE ds.doctor_id = doc.id AND s.department_id = $4))
         AND ($5::uuid[] IS NULL OR items.cnt IS NOT NULL OR EXISTS (SELECT 1 FROM doctor_services ds2 JOIN services s2 ON s2.id = ds2.service_id WHERE ds2.doctor_id = doc.id AND s2.department_id = ANY($5::uuid[])))
       ORDER BY amount DESC, u.last_name`,
      [BILLABLE_EXCLUDED, range.from ?? null, range.to ?? null, query.departmentId ?? null, scope],
    );
    return rows.map((r) => ({
      doctorId: r.doctor_id,
      name: `Dr. ${r.last_name} ${r.first_name}`,
      specialty: r.specialty,
      roomNumber: r.room_number,
      servicesCount: Number(r.services_count),
      patientsServed: Number(r.patients_served),
      amount: num(r.amount),
    }));
  }

  async departmentStats(query: StatsQueryDto, scope: PaymentScope = null): Promise<DepartmentStat[]> {
    const range = dayRangeToUtc(await this.tz(), query.dateFrom, query.dateTo);
    const rows: { department_id: string; name: string; services_count: string; amount: string; patients: string }[] =
      await this.dataSource.query(
        `SELECT d.id AS department_id, d.name,
                COALESCE(agg.services_count, 0) AS services_count, COALESCE(agg.amount, 0) AS amount,
                COALESCE(agg.patients, 0) AS patients
         FROM departments d
         LEFT JOIN (
           SELECT i.department_id, SUM(i.quantity) AS services_count, SUM(i.amount) AS amount, COUNT(DISTINCT p.patient_id) AS patients
           FROM payment_items i JOIN payments p ON p.id = i.payment_id
           WHERE p.deleted_at IS NULL AND NOT (p.status = ANY($1::payment_status[]))
             AND ($2::timestamptz IS NULL OR p.created_at >= $2) AND ($3::timestamptz IS NULL OR p.created_at < $3)
           GROUP BY i.department_id
         ) agg ON agg.department_id = d.id
         WHERE ($4::uuid IS NULL OR d.id = $4) AND ($5::uuid[] IS NULL OR d.id = ANY($5::uuid[]))
         ORDER BY amount DESC, d.sort_order`,
        [BILLABLE_EXCLUDED, range.from ?? null, range.to ?? null, query.departmentId ?? null, scope],
      );
    return rows.map((r) => ({
      departmentId: r.department_id,
      name: r.name,
      servicesCount: Number(r.services_count),
      amount: num(r.amount),
      patients: Number(r.patients),
    }));
  }

  async paymentMethodStats(range: UtcRange, scope: PaymentScope = null): Promise<PaymentMethodStat[]> {
    const rows: { method: PaymentMethod; amount: string; count: string }[] = await this.dataSource.query(
      `SELECT tx.method, COALESCE(SUM((${SIGNED_AMOUNT}) * ${scopeShareSql('p', '$3')}), 0) AS amount,
              COUNT(DISTINCT tx.payment_id) FILTER (WHERE tx.type = 'PAYMENT') AS count
       FROM payment_transactions tx
       JOIN payments p ON p.id = tx.payment_id AND p.deleted_at IS NULL
       WHERE ($1::timestamptz IS NULL OR tx.created_at >= $1) AND ($2::timestamptz IS NULL OR tx.created_at < $2)
         AND ${scopeVisibleSql('p', '$3')}
       GROUP BY tx.method`,
      [range.from ?? null, range.to ?? null, scope],
    );
    return Object.values(PaymentMethod).map((method) => {
      const r = rows.find((x) => x.method === method);
      return { method, amount: num(r?.amount), count: Number(r?.count ?? 0) };
    });
  }

  // ─────────────── Month comparison ───────────────

  /** Departments and doctors of a month against the previous month (day for day while the month is in progress). */
  async monthComparison(query: MonthCompareQueryDto, scope: PaymentScope = null): Promise<MonthComparison> {
    const tz = await this.tz();
    const w = monthWindows(query.month, dateInTz(tz));
    if (w === 'FUTURE') throw new BadRequestException({ code: 'MONTH_IN_FUTURE', message: 'This month has not started yet' });

    const [curDeps, prevDeps, curDocs, prevDocs, curPatients, prevPatients] = await Promise.all([
      this.departmentStats(w.current, scope),
      this.departmentStats(w.previous, scope),
      this.doctorStats(w.current, scope),
      this.doctorStats(w.previous, scope),
      this.distinctPatients(w.current, tz, scope),
      this.distinctPatients(w.previous, tz, scope),
    ]);

    const row = (id: string, name: string, cur: CompareMetrics, prev: CompareMetrics, specialty?: string): CompareRow => ({
      id,
      name,
      ...(specialty !== undefined ? { specialty } : {}),
      current: cur,
      previous: prev,
      amountChange: changePercent(cur.amount, prev.amount),
      servicesChange: changePercent(cur.servicesCount, prev.servicesCount),
      patientsChange: changePercent(cur.patients, prev.patients),
    });
    const empty = (m: CompareMetrics) => !m.amount && !m.servicesCount && !m.patients;
    const byAmount = (a: CompareRow, b: CompareRow) => b.current.amount - a.current.amount || b.previous.amount - a.previous.amount;

    const prevDepMap = new Map(prevDeps.map((d) => [d.departmentId, d]));
    const departments = curDeps
      .map((d) => {
        const p = prevDepMap.get(d.departmentId);
        return row(
          d.departmentId,
          d.name,
          { amount: d.amount, servicesCount: d.servicesCount, patients: d.patients },
          { amount: p?.amount ?? 0, servicesCount: p?.servicesCount ?? 0, patients: p?.patients ?? 0 },
        );
      })
      .filter((r) => !(empty(r.current) && empty(r.previous)))
      .sort(byAmount);

    const prevDocMap = new Map(prevDocs.map((d) => [d.doctorId, d]));
    const doctors = curDocs
      .map((d) => {
        const p = prevDocMap.get(d.doctorId);
        return row(
          d.doctorId,
          d.name,
          { amount: d.amount, servicesCount: d.servicesCount, patients: d.patientsServed },
          { amount: p?.amount ?? 0, servicesCount: p?.servicesCount ?? 0, patients: p?.patientsServed ?? 0 },
          d.specialty,
        );
      })
      .filter((r) => !(empty(r.current) && empty(r.previous)))
      .sort(byAmount);

    const total = (rows: { amount: number; servicesCount: number }[], patients: number): CompareMetrics => ({
      amount: roundMoney(rows.reduce((a, r) => a + r.amount, 0)),
      servicesCount: rows.reduce((a, r) => a + r.servicesCount, 0),
      patients,
    });
    const { id: _i, name: _n, ...totals } = row('', '', total(curDeps, curPatients), total(prevDeps, prevPatients));

    return { month: w.month, previousMonth: w.previousMonth, current: w.current, previous: w.previous, partial: w.partial, totals, departments, doctors };
  }

  /** Patients with at least one billable service in the window (within the scope departments). */
  private async distinctPatients(window: { dateFrom: string; dateTo: string }, tz: string, scope: PaymentScope): Promise<number> {
    const range = dayRangeToUtc(tz, window.dateFrom, window.dateTo);
    const [r]: { n: string }[] = await this.dataSource.query(
      `SELECT COUNT(DISTINCT p.patient_id) AS n
       FROM payment_items i JOIN payments p ON p.id = i.payment_id
       WHERE p.deleted_at IS NULL AND NOT (p.status = ANY($1::payment_status[]))
         AND p.created_at >= $2 AND p.created_at < $3
         AND ($4::uuid[] IS NULL OR i.department_id = ANY($4::uuid[]))`,
      [BILLABLE_EXCLUDED, range.from, range.to, scope],
    );
    return Number(r?.n ?? 0);
  }


  // ─────────────── Queues ───────────────

  async queueReport(query: QueueReportQueryDto, scope: PaymentScope = null): Promise<Paginated<QueueTicket>> {
    const where: string[] = ['1=1'];
    const params: Record<string, unknown> = {};
    if (query.dateFrom) {
      where.push('t.queueDate >= :from');
      params.from = query.dateFrom.slice(0, 10);
    }
    if (query.dateTo) {
      where.push('t.queueDate <= :to');
      params.to = query.dateTo.slice(0, 10);
    }
    if (query.doctorId) {
      where.push('t.doctorId = :doctorId');
      params.doctorId = query.doctorId;
    }
    if (query.departmentId) {
      where.push('t.departmentId = :departmentId');
      params.departmentId = query.departmentId;
    }
    if (scope) {
      where.push('t.departmentId = ANY(:scopeDeps)');
      params.scopeDeps = scope;
    }
    const whereNoStatus = where.join(' AND ');
    if (query.status?.length) {
      where.push('t.status IN (:...status)');
      params.status = query.status;
    }
    const repo = this.dataSource.getRepository(QueueTicket);
    const sort = resolveSort(query.sortBy, { createdAt: 't.createdAt', sequence: 't.sequence', queueDate: 't.queueDate' });
    const idsQb = repo.createQueryBuilder('t').select('t.id', 'id').where(where.join(' AND '), params).orderBy(sort, query.sortOrder).addOrderBy('t.id');
    const total = await idsQb.getCount();
    const ids = (await idsQb.offset(query.skip).limit(query.limit).getRawMany<{ id: string }>()).map((r) => r.id);
    const rows = ids.length ? await ticketQuery(this.dataSource.manager).where('t.id IN (:...ids)', { ids }).getMany() : [];
    const byId = new Map(rows.map((t) => [t.id, presentTicket(t)]));

    const agg = await repo
      .createQueryBuilder('t')
      .select('t.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where(whereNoStatus, params)
      .groupBy('t.status')
      .getRawMany<{ status: QueueStatus; count: string }>();
    const avg = await repo
      .createQueryBuilder('t')
      .select('AVG(EXTRACT(EPOCH FROM (t.calledAt - t.createdAt)) / 60)', 'wait')
      .addSelect('AVG(EXTRACT(EPOCH FROM (t.completedAt - t.startedAt)) / 60) FILTER (WHERE t.completedAt IS NOT NULL)', 'service')
      .where(whereNoStatus, params)
      .andWhere('t.calledAt IS NOT NULL')
      .getRawOne<{ wait: string | null; service: string | null }>();
    const summary: QueueSummary = {
      WAITING: 0, CALLED: 0, IN_PROGRESS: 0, COMPLETED: 0, SKIPPED: 0, CANCELLED: 0,
      avgWaitMinutes: avg?.wait ? Math.round(Number(avg.wait) * 10) / 10 : null,
      avgServiceMinutes: avg?.service ? Math.round(Number(avg.service) * 10) / 10 : null,
    };
    for (const a of agg) summary[a.status] = Number(a.count);
    return paginated(ids.map((id) => byId.get(id)).filter((t): t is QueueTicket => Boolean(t)), total, query.page, query.limit, { summary });
  }

  // ─────────────── Dashboard ───────────────

  async dashboard(scope: PaymentScope = null): Promise<DashboardStats> {
    const tz = await this.tz();
    const today = dateInTz(tz);
    const todayRange = dayRangeToUtc(tz, today, today);
    const monthStart = `${today.slice(0, 8)}01`;
    const monthRange = dayRangeToUtc(tz, monthStart, today);
    const monthQuery: StatsQueryDto = { dateFrom: monthStart, dateTo: today };

    const [counts] = await this.dataSource.query<Record<string, string>[]>(
      `SELECT
         (SELECT COUNT(DISTINCT p.patient_id) FROM payments p
            WHERE p.deleted_at IS NULL AND p.status <> 'CANCELLED' AND p.created_at >= $1 AND p.created_at < $2
              AND ${scopeVisibleSql('p', '$6')}) AS patients,
         (SELECT COUNT(*) FROM patients pt WHERE pt.created_at >= $1 AND pt.created_at < $2) AS new_patients,
         (SELECT COALESCE(SUM(i.quantity), 0) FROM payment_items i JOIN payments p ON p.id = i.payment_id
            WHERE p.deleted_at IS NULL AND p.status <> 'CANCELLED' AND p.created_at >= $1 AND p.created_at < $2
              AND ($6::uuid[] IS NULL OR i.department_id = ANY($6::uuid[]))) AS services,
         (SELECT COUNT(*) FROM payments p
            WHERE p.deleted_at IS NULL AND p.status <> 'CANCELLED' AND p.created_at >= $1 AND p.created_at < $2
              AND ${scopeVisibleSql('p', '$6')}) AS payments,
         (SELECT COUNT(*) FROM queue_tickets t WHERE t.queue_date = $3 AND t.status = 'WAITING') AS waiting,
         (SELECT COUNT(*) FROM queue_tickets t WHERE t.queue_date = $3 AND t.status IN ('CALLED', 'IN_PROGRESS')) AS in_progress,
         (SELECT COUNT(*) FROM queue_tickets t WHERE t.queue_date = $3 AND t.status = 'COMPLETED') AS completed,
         (SELECT COUNT(*) FROM doctors d JOIN users u ON u.id = d.user_id WHERE d.is_available = true AND u.status = $4) AS active_doctors,
         (SELECT COUNT(*) FROM kiosk_requests k WHERE k.status = ANY($5::kiosk_request_status[])) AS pending_kiosk`,
      [todayRange.from, todayRange.to, today, UserStatus.ACTIVE, [KioskRequestStatus.NEW, KioskRequestStatus.IN_REVIEW], scope],
    );

    const [revenue, revenueLast30Days, paymentMethods, topServices, doctors, departments] = await Promise.all([
      this.revenueSummary(todayRange, undefined, false, scope),
      this.revenueSeries({ period: ReportPeriod.DAILY, dateFrom: shiftDays(today, -29), dateTo: today }, false, scope),
      this.paymentMethodStats(monthRange, scope),
      this.serviceStats(monthQuery, TOP_SERVICES_LIMIT, scope),
      this.doctorStats(monthQuery, scope),
      this.departmentStats(monthQuery, scope),
    ]);

    return {
      today: {
        patients: Number(counts.patients),
        newPatients: Number(counts.new_patients),
        services: Number(counts.services),
        payments: Number(counts.payments),
        revenue,
        waiting: Number(counts.waiting),
        inProgress: Number(counts.in_progress),
        completed: Number(counts.completed),
        activeDoctors: Number(counts.active_doctors),
        pendingKioskRequests: Number(counts.pending_kiosk),
      },
      revenueLast30Days,
      paymentMethods,
      topServices,
      doctors,
      departments,
    };
  }
}
