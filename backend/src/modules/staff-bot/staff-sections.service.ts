import { Injectable } from '@nestjs/common';
import { formatInTimeZone } from 'date-fns-tz';
import { DataSource } from 'typeorm';
import { QueueStatus } from '../../common/constants/enums';
import { hasAnyPermission } from '../../common/permissions/effective-permissions';
import { paymentScopeOf } from '../../common/permissions/payment-scope';
import { AuthUser } from '../../common/types/auth.types';
import { formatMoney } from '../../common/utils/money.util';
import { dateInTz, formatDate, timeInTz } from '../../common/utils/time.util';
import { AppointmentsService } from '../appointments/appointments.service';
import { AppointmentQueryDto } from '../appointments/dto/appointment.dto';
import { BranchDirectory } from '../branches/branch-directory.service';
import { LabCriticalService } from '../lab-registers/lab-critical.service';
import { QueuesService } from '../queues/queues.service';
import { ReagentsService } from '../reagents/reagents.service';
import { ReportsService } from '../reports/reports.service';
import { SettingsService } from '../settings/settings.service';
import { dayLabel } from '../patient-bot/domain/booking-format';
import type { BotLang } from '../patient-bot/entities/telegram-chat.entity';
import { StaffSection, staffText } from './staff-bot.texts';

const NEXT_TICKETS = 10;
const REAGENT_ROWS = 20;
const DAY_MS = 24 * 60 * 60_000;

/**
 * The bot's pages. Each takes its numbers from the service behind the matching page of the application, inside the
 * employee's own branch scope. Telegram is outside the clinic's system: no patient name, phone, test or value here.
 */
@Injectable()
export class StaffSectionsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
    private readonly branches: BranchDirectory,
    private readonly queues: QueuesService,
    private readonly appointments: AppointmentsService,
    private readonly reports: ReportsService,
    private readonly critical: LabCriticalService,
    private readonly reagents: ReagentsService,
  ) {}

  text(section: StaffSection, user: AuthUser, lang: BotLang): Promise<string> {
    switch (section) {
      case 'queue':
        return this.queue(user, lang);
      case 'bookings':
        return this.bookings(user, lang);
      case 'report':
        return this.report(user, lang);
      case 'lab':
        return this.lab(user, lang);
      case 'reagents':
        return this.stock(lang);
    }
  }

  /** Nobody came and nothing was paid today: an evening report would only say zeros. */
  async quietDay(user: AuthUser): Promise<boolean> {
    const { today } = await this.reports.dashboard(paymentScopeOf(user));
    return !today.payments && !today.completed && !today.revenue.total && !today.revenue.refunded;
  }

  private async queue(user: AuthUser, lang: BotLang): Promise<string> {
    const tickets = await this.queues.my(user);
    const of = (...st: QueueStatus[]) => tickets.filter((t) => st.includes(t.status));
    const active = of(QueueStatus.CALLED, QueueStatus.IN_PROGRESS);
    const waiting = await this.queues.waitingOrder(user.doctorId!);
    const lines = [
      staffText(lang, 'queueTitle', { time: await this.now() }),
      staffText(lang, 'queueCounts', { waiting: waiting.length, active: active.length, done: of(QueueStatus.COMPLETED).length, skipped: of(QueueStatus.SKIPPED).length }),
    ];
    if (active.length) lines.push(staffText(lang, 'queueNow', { numbers: active.map((t) => t.ticketNumber).join(', ') }));
    if (waiting.length) lines.push(staffText(lang, 'queueNext', { numbers: waiting.slice(0, NEXT_TICKETS).join(', ') + (waiting.length > NEXT_TICKETS ? ' …' : '') }));
    return lines.join('\n\n');
  }

  private async bookings(user: AuthUser, lang: BotLang): Promise<string> {
    const tz = await this.settings.getTimezone();
    const lines = [staffText(lang, 'bookingsTitle')];
    for (const day of [dateInTz(tz), dateInTz(tz, new Date(Date.now() + DAY_MS))]) {
      const query = Object.assign(new AppointmentQueryDto(), { dateFrom: day, dateTo: day, status: ['BOOKED'], doctorId: user.doctorId!, limit: 100 });
      const { items } = await this.appointments.findAll(query, user);
      const times = items.map((a) => `${formatInTimeZone(a.startsAt, tz, 'HH:mm')}${a.confirmedAt ? staffText(lang, 'confirmed') : ''}`).join(', ');
      lines.push(items.length ? staffText(lang, 'bookingsDay', { day: dayLabel(lang, day), count: items.length, times }) : staffText(lang, 'bookingsNone', { day: dayLabel(lang, day) }));
    }
    return lines.join('\n\n');
  }

  private async report(user: AuthUser, lang: BotLang): Promise<string> {
    const s = await this.settings.getAll();
    const payments = paymentScopeOf(user);
    const { today } = await this.reports.dashboard(payments);
    const { cash, card, transfer, contract, total, refunded, debt } = today.revenue;
    const money = Object.fromEntries(Object.entries({ cash, card, transfer, contract, total, refunded, debt }).map(([k, v]) => [k, formatMoney(v)]));
    const place = await this.branches.currentName();
    const lines = [
      staffText(lang, 'reportTitle', { date: formatDate(new Date(), s.timezone), time: await this.now() }) + (place ? `\n🏥 ${place}` : ''),
      staffText(lang, 'reportBody', { ...money, currency: s.currency, patients: today.patients, newPatients: today.newPatients, services: today.services, waiting: today.waiting, completed: today.completed }),
    ];
    if (user.branchId === null && (await this.branches.active()).length > 1) {
      const day = dateInTz(s.timezone);
      const rows = (await this.reports.branchStats({ dateFrom: day, dateTo: day }, payments)).filter((b) => b.isActive);
      lines.push([staffText(lang, 'reportBranches'), ...rows.map((b) => staffText(lang, 'reportBranch', { name: b.name, total: formatMoney(b.revenue.total), currency: s.currency, visits: b.visitsCompleted }))].join('\n'));
    }
    return lines.join('\n\n');
  }

  private async lab(user: AuthUser, lang: BotLang): Promise<string> {
    const lines = [staffText(lang, 'labTitle', { time: await this.now() }), staffText(lang, 'labCritical', await this.critical.openCount(user))];
    if (hasAnyPermission(user, ['LAB_REPORTS_APPROVE'])) {
      const [row] = await this.dataSource.query<{ reports: number; protocols: number }[]>(
        `SELECT (SELECT count(*)::int FROM lab_reports WHERE status = 'SUBMITTED') AS reports, (SELECT count(*)::int FROM test_protocols WHERE status = 'SUBMITTED') AS protocols`,
      );
      lines.push(staffText(lang, 'labApprove', row));
    }
    return lines.join('\n\n');
  }

  private async stock(lang: BotLang): Promise<string> {
    const { low, out } = await this.reagents.summary();
    if (!low && !out) return staffText(lang, 'reagentsOk');
    const rows = await this.dataSource.query<{ name: string; unit: string; quantity: string; branch: string }[]>(
      `SELECT r.name, r.unit, r.quantity, b.name AS branch FROM reagents r JOIN branches b ON b.id = r.branch_id
        WHERE r.is_active AND (r.quantity <= 0 OR (r.min_quantity > 0 AND r.quantity <= r.min_quantity))
        ORDER BY (r.quantity > 0), b.name, r.name LIMIT ${REAGENT_ROWS}`,
    );
    const several = new Set(rows.map((r) => r.branch)).size > 1;
    const lines = rows.map((r) => `${Number(r.quantity) <= 0 ? '🔴' : '🟡'} ${r.name}: ${formatMoney(Number(r.quantity))} ${r.unit}${several ? ` (${r.branch})` : ''}`);
    if (low + out > rows.length) lines.push(staffText(lang, 'reagentsMore', { count: low + out - rows.length }));
    return `${staffText(lang, 'reagentsTitle', { low, out })}\n\n${lines.join('\n')}`;
  }

  private async now(): Promise<string> {
    return timeInTz(await this.settings.getTimezone());
  }
}
