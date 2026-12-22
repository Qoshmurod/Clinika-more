import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditAction, ExportFormat, Gender, PaymentMethod, PaymentStatus, QueueStatus, ReportType } from '../../common/constants/enums';
import { I18nKey, Lang } from '../../common/i18n/i18n.types';
import { translator } from '../../common/i18n/i18n.util';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { paymentScopeOf } from '../../common/permissions/payment-scope';
import { formatMoney } from '../../common/utils/money.util';
import { fullName, shortDoctorName } from '../../common/utils/person.util';
import { formatDate, formatDateTime } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { AuditQueryDto } from '../audit/dto/audit-query.dto';
import { LoginHistoryQueryDto } from '../login-history/dto/login-history-query.dto';
import { LoginHistoryService } from '../login-history/login-history.service';
import { PatientQueryDto } from '../patients/dto/patient.dto';
import { PatientsService } from '../patients/patients.service';
import { PaymentQueryDto } from '../payments/dto/payment.dto';
import { Payment } from '../payments/entities/payment.entity';
import { PaymentsService } from '../payments/payments.service';
import { QueueReportQueryDto } from '../reports/dto/report.dto';
import { ReportsService } from '../reports/reports.service';
import { RevenueSummary } from '../reports/reports.types';
import { SettingsService } from '../settings/settings.service';
import { ExportQueryDto } from './dto/export-query.dto';
import { renderPdf } from './renderers/pdf.renderer';
import { ReportTable } from './renderers/report-table';
import { renderXlsx } from './renderers/xlsx.renderer';

/** Hard cap to keep exports bounded in memory/time. */
const EXPORT_MAX_ROWS = 10_000;

const MIME: Record<ExportFormat, string> = {
  [ExportFormat.XLSX]: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  [ExportFormat.PDF]: 'application/pdf',
};

const TITLES: Record<ReportType, I18nKey> = {
  [ReportType.PAYMENTS]: 'report.title.payments',
  [ReportType.PATIENTS]: 'report.title.patients',
  [ReportType.SERVICES]: 'report.title.services',
  [ReportType.DOCTORS]: 'report.title.doctors',
  [ReportType.QUEUES]: 'report.title.queues',
  [ReportType.AUDIT]: 'report.title.audit',
  [ReportType.LOGIN_HISTORY]: 'report.title.login-history',
};

const pick = <T extends string>(values: string[] | undefined, allowed: Record<string, T>): T[] | undefined => {
  if (!values?.length) return undefined;
  const valid = Object.values(allowed);
  const bad = values.filter((v) => !valid.includes(v as T));
  if (bad.length) throw new BadRequestException(`Invalid filter value(s): ${bad.join(', ')}`);
  return values as T[];
};

const withLimit = <T extends object>(dto: T, extra: Partial<T>): T => Object.assign(dto, { page: 1, limit: EXPORT_MAX_ROWS }, extra);

export interface ExportFile {
  buffer: Buffer;
  filename: string;
  mime: string;
}

@Injectable()
export class ExportsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
    private readonly reports: ReportsService,
    private readonly payments: PaymentsService,
    private readonly patients: PatientsService,
    private readonly audit: AuditService,
    private readonly loginHistory: LoginHistoryService,
  ) {}

  /** `viewer` decides visibility of super admin rows in audit / login-history exports; `lang` is the document language. */
  async export(type: ReportType, query: ExportQueryDto, viewer: AuthUser, meta: RequestMeta, lang: Lang): Promise<ExportFile> {
    const table = await this.buildTable(type, query, viewer, lang);
    const buffer = query.format === ExportFormat.PDF ? await renderPdf(table) : await renderXlsx(table);
    const stamp = new Date().toISOString().slice(0, 10);
    await this.audit.log({
      userId: viewer.id,
      action: AuditAction.EXPORT,
      module: AUDIT_MODULES.REPORTS,
      entity: 'Report',
      entityId: null,
      newValue: { type, format: query.format, dateFrom: query.dateFrom ?? null, dateTo: query.dateTo ?? null, rows: table.rows.length },
      description: `Exported ${type} (${query.format})`,
      meta,
    });
    return { buffer, filename: `${type}-${stamp}.${query.format}`, mime: MIME[query.format] };
  }

  private async buildTable(type: ReportType, q: ExportQueryDto, viewer: AuthUser, lang: Lang): Promise<ReportTable> {
    const tr = translator(lang);
    const settings = await this.settings.getAll();
    const tz = settings.timezone;
    const period =
      q.dateFrom || q.dateTo
        ? `${q.dateFrom ? formatDate(new Date(`${q.dateFrom.slice(0, 10)}T12:00:00Z`), 'UTC') : '…'} - ${
            q.dateTo ? formatDate(new Date(`${q.dateTo.slice(0, 10)}T12:00:00Z`), 'UTC') : '…'
          }`
        : tr('common.allPeriod');
    const base = {
      title: tr(TITLES[type]),
      period,
      hospitalName: settings.hospitalName,
      generatedAt: formatDateTime(new Date(), tz),
    };
    const dt = (d: Date | null | undefined): string => (d ? formatDateTime(d, tz) : '');

    switch (type) {
      case ReportType.PAYMENTS: {
        const pq = withLimit(new PaymentQueryDto(), {
          dateFrom: q.dateFrom, dateTo: q.dateTo, search: q.search,
          status: pick(q.status, PaymentStatus), method: pick(q.method, PaymentMethod),
          doctorId: q.doctorId, serviceId: q.serviceId, departmentId: q.departmentId, patientId: q.patientId,
        });
        const report = await this.reports.paymentsReport(pq, paymentScopeOf(viewer));
        const summary = report.extra?.summary as RevenueSummary;
        const payments = report.items as Payment[];
        const patientsCount = new Set(payments.map((p) => p.patientId)).size;
        const servicesCount = payments.reduce((acc, p) => acc + p.items.length, 0);
        return {
          ...base,
          summary: [
            { label: tr('report.summary.totalPatients'), value: formatMoney(patientsCount) },
            { label: tr('report.summary.totalServices'), value: formatMoney(servicesCount) },
            { label: tr('report.summary.totalPayments'), value: formatMoney(report.meta.total) },
            { label: tr('report.summary.totalRevenue'), value: `${formatMoney(summary.total)} UZS` },
            {
              label: tr('report.summary.byMethod'),
              value: `${formatMoney(summary.cash)} / ${formatMoney(summary.card)} / ${formatMoney(summary.transfer)} / ${formatMoney(summary.contract)} UZS`,
            },
            { label: tr('report.summary.refundedDebt'), value: `${formatMoney(summary.refunded)} / ${formatMoney(summary.debt)} UZS` },
          ],
          columns: [
            { key: 'receipt', header: tr('report.col.receipt'), width: 16 },
            { key: 'date', header: tr('report.col.date'), width: 15 },
            { key: 'patient', header: tr('report.col.patient'), width: 24 },
            { key: 'services', header: tr('report.col.services'), width: 34 },
            { key: 'method', header: tr('report.col.method'), width: 12 },
            { key: 'status', header: tr('report.col.status'), width: 14 },
            { key: 'total', header: tr('report.col.total'), width: 13, money: true },
            { key: 'paid', header: tr('report.col.paid'), width: 13, money: true },
            { key: 'remaining', header: tr('report.col.remaining'), width: 12, money: true },
            { key: 'refunded', header: tr('report.col.refunded'), width: 12, money: true },
          ],
          rows: payments.map((p) => ({
            receipt: p.receiptNumber,
            date: dt(p.createdAt),
            patient: fullName(p.patient),
            services: p.items.map((i) => i.serviceName).join(', '),
            method: tr(`enum.paymentMethod.${p.reportMethod ?? p.method}`),
            status: p.status,
            total: p.totalAmount,
            paid: p.paidAmount,
            remaining: p.remainingAmount,
            refunded: p.refundedAmount,
          })),
        };
      }
      case ReportType.PATIENTS: {
        const pq = withLimit(new PatientQueryDto(), {
          dateFrom: q.dateFrom, dateTo: q.dateTo, search: q.search, gender: q.gender as Gender | undefined,
        });
        const res = await this.patients.findAll(pq);
        return {
          ...base,
          summary: [{ label: tr('report.summary.totalPatients'), value: formatMoney(res.meta.total) }],
          columns: [
            { key: 'code', header: tr('report.col.id'), width: 12 },
            { key: 'name', header: tr('report.col.name'), width: 30 },
            { key: 'birthDate', header: tr('report.col.birthDate'), width: 13 },
            { key: 'gender', header: tr('report.col.gender'), width: 9 },
            { key: 'phone', header: tr('report.col.phone'), width: 16 },
            { key: 'passport', header: tr('report.col.passport'), width: 14 },
            { key: 'address', header: tr('report.col.address'), width: 28 },
            { key: 'createdAt', header: tr('report.col.registeredAt'), width: 15 },
          ],
          rows: res.items.map((p) => ({
            code: p.patientCode,
            name: fullName(p),
            birthDate: p.birthDate ?? '',
            gender: p.gender === Gender.MALE ? tr('enum.gender.MALE') : p.gender === Gender.FEMALE ? tr('enum.gender.FEMALE') : '',
            phone: p.phone ?? '',
            passport: p.passport ?? '',
            address: p.address ?? '',
            createdAt: dt(p.createdAt),
          })),
        };
      }
      case ReportType.SERVICES: {
        const stats = await this.reports.serviceStats({ dateFrom: q.dateFrom, dateTo: q.dateTo, departmentId: q.departmentId }, undefined, paymentScopeOf(viewer));
        const count = stats.reduce((a, s) => a + s.count, 0);
        const amount = stats.reduce((a, s) => a + s.amount, 0);
        return {
          ...base,
          summary: [
            { label: tr('report.summary.totalServices'), value: formatMoney(count) },
            { label: tr('report.summary.totalAmount'), value: `${formatMoney(amount)} UZS` },
          ],
          columns: [
            { key: 'code', header: tr('report.col.code'), width: 12 },
            { key: 'name', header: tr('report.col.service'), width: 36 },
            { key: 'department', header: tr('report.col.department'), width: 22 },
            { key: 'count', header: tr('report.col.count'), width: 10, align: 'right' },
            { key: 'amount', header: tr('report.col.amount'), width: 16, money: true },
          ],
          rows: stats.map((s) => ({ code: s.code, name: s.name, department: s.departmentName, count: s.count, amount: s.amount })),
        };
      }
      case ReportType.DOCTORS: {
        const stats = await this.reports.doctorStats({ dateFrom: q.dateFrom, dateTo: q.dateTo, departmentId: q.departmentId }, paymentScopeOf(viewer));
        return {
          ...base,
          summary: [
            { label: tr('report.summary.doctors'), value: String(stats.length) },
            { label: tr('report.summary.patientsServed'), value: formatMoney(stats.reduce((a, s) => a + s.patientsServed, 0)) },
            { label: tr('report.summary.totalAmount'), value: `${formatMoney(stats.reduce((a, s) => a + s.amount, 0))} UZS` },
          ],
          columns: [
            { key: 'name', header: tr('report.col.doctor'), width: 28 },
            { key: 'specialty', header: tr('report.col.specialty'), width: 20 },
            { key: 'room', header: tr('report.col.room'), width: 8 },
            { key: 'services', header: tr('report.col.servicesCount'), width: 12, align: 'right' },
            { key: 'served', header: tr('report.col.patientsServed'), width: 14, align: 'right' },
            { key: 'amount', header: tr('report.col.amount'), width: 16, money: true },
          ],
          rows: stats.map((s) => ({
            name: s.name, specialty: s.specialty, room: s.roomNumber, services: s.servicesCount, served: s.patientsServed, amount: s.amount,
          })),
        };
      }
      case ReportType.QUEUES: {
        const qq = withLimit(new QueueReportQueryDto(), {
          dateFrom: q.dateFrom, dateTo: q.dateTo, doctorId: q.doctorId, departmentId: q.departmentId, status: pick(q.status, QueueStatus),
        });
        const res = await this.reports.queueReport(qq, paymentScopeOf(viewer));
        const s = res.extra?.summary as Record<string, number | null>;
        return {
          ...base,
          summary: [
            { label: tr('report.summary.totalQueues'), value: formatMoney(res.meta.total) },
            { label: tr('report.summary.queueTriple'), value: `${s.COMPLETED} / ${s.WAITING} / ${s.CANCELLED}` },
            { label: tr('report.summary.avgWait'), value: s.avgWaitMinutes === null ? '—' : String(s.avgWaitMinutes) },
            { label: tr('report.summary.avgService'), value: s.avgServiceMinutes === null ? '—' : String(s.avgServiceMinutes) },
          ],
          columns: [
            { key: 'ticket', header: tr('report.col.ticket'), width: 9 },
            { key: 'date', header: tr('report.col.date'), width: 11 },
            { key: 'patient', header: tr('report.col.patient'), width: 24 },
            { key: 'doctor', header: tr('report.col.doctor'), width: 22 },
            { key: 'department', header: tr('report.col.department'), width: 16 },
            { key: 'room', header: tr('report.col.room'), width: 7 },
            { key: 'status', header: tr('report.col.status'), width: 12 },
            { key: 'created', header: tr('report.col.created'), width: 14 },
            { key: 'called', header: tr('report.col.called'), width: 14 },
            { key: 'completed', header: tr('report.col.completed'), width: 14 },
          ],
          rows: res.items.map((t) => ({
            ticket: t.ticketNumber,
            date: t.queueDate,
            patient: fullName(t.patient),
            doctor: shortDoctorName(t.doctor?.user),
            department: t.department?.name ?? '',
            room: t.roomNumber ?? '',
            status: t.status,
            created: dt(t.createdAt),
            called: dt(t.calledAt),
            completed: dt(t.completedAt),
          })),
        };
      }
      case ReportType.AUDIT: {
        const aq = withLimit(new AuditQueryDto(), {
          dateFrom: q.dateFrom, dateTo: q.dateTo, search: q.search, action: q.action, module: q.module, userId: q.userId,
        });
        const res = await this.audit.findAll(aq, viewer);
        return {
          ...base,
          summary: [{ label: tr('report.summary.records'), value: formatMoney(res.meta.total) }],
          columns: [
            { key: 'date', header: tr('report.col.date'), width: 14 },
            { key: 'user', header: tr('report.col.user'), width: 18 },
            { key: 'action', header: tr('report.col.action'), width: 13 },
            { key: 'module', header: tr('report.col.module'), width: 11 },
            { key: 'entity', header: tr('report.col.entity'), width: 13 },
            { key: 'description', header: tr('report.col.description'), width: 40 },
            { key: 'ip', header: tr('report.col.ip'), width: 13 },
          ],
          rows: res.items.map((a) => ({
            date: dt(a.createdAt),
            user: a.user ? `${a.user.login} (${a.user.lastName} ${a.user.firstName})` : 'system',
            action: a.action,
            module: a.module,
            entity: a.entity,
            description: a.description ?? '',
            ip: a.ip ?? '',
          })),
        };
      }
      case ReportType.LOGIN_HISTORY: {
        const lq = withLimit(new LoginHistoryQueryDto(), {
          dateFrom: q.dateFrom, dateTo: q.dateTo, search: q.search, userId: q.userId, success: q.success,
        });
        const res = await this.loginHistory.findAll(lq, viewer);
        return {
          ...base,
          summary: [
            { label: tr('report.summary.totalAttempts'), value: formatMoney(res.meta.total) },
            { label: tr('report.summary.failed'), value: formatMoney(res.items.filter((h) => !h.success).length) },
          ],
          columns: [
            { key: 'date', header: tr('report.col.loginAt'), width: 14 },
            { key: 'logout', header: tr('report.col.logoutAt'), width: 14 },
            { key: 'login', header: tr('report.col.login'), width: 12 },
            { key: 'user', header: tr('report.col.user'), width: 20 },
            { key: 'result', header: tr('report.col.result'), width: 18 },
            { key: 'ip', header: tr('report.col.ip'), width: 13 },
            { key: 'browser', header: tr('report.col.browser'), width: 14 },
            { key: 'os', header: tr('report.col.os'), width: 12 },
            { key: 'device', header: tr('report.col.device'), width: 9 },
          ],
          rows: res.items.map((h) => ({
            date: dt(h.loginAt),
            logout: dt(h.logoutAt),
            login: h.loginAttempt,
            user: h.user ? `${h.user.lastName} ${h.user.firstName}` : '',
            result: h.success ? tr('report.result.success') : `${tr('report.result.failed')} (${h.failureReason ?? ''})`,
            ip: h.ip ?? '',
            browser: h.browser ?? '',
            os: h.os ?? '',
            device: h.device ?? '',
          })),
        };
      }
      default:
        throw new BadRequestException(`Unknown report type ${String(type)}`);
    }
  }
}
