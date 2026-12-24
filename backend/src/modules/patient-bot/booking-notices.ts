import { Injectable, Logger } from '@nestjs/common';
import { Bot, GrammyError, InlineKeyboard } from 'grammy';
import { runInBranch } from '../../common/branch-scope/branch-scope';
import { timeInTz } from '../../common/utils/time.util';
import { AppointmentChange } from '../appointments/appointment.events';
import { AppointmentsService, AppointmentView } from '../appointments/appointments.service';
import { PatientBookingService } from '../appointments/patient-booking.service';
import { BranchDirectory } from '../branches/branch-directory.service';
import { SettingsService } from '../settings/settings.service';
import { BotDataService } from './bot-data.service';
import { botText, BotTextKey } from './bot.texts';
import { bookingCard } from './domain/booking-format';

const CHANGE_TEXT = { BOOKED: 'noticeBooked', MOVED: 'noticeMoved', CANCELLED: 'noticeCancelled' } as const satisfies Record<AppointmentChange['kind'], BotTextKey>;
/** The day-before reminder waits for the morning; the one two hours before cannot. */
const QUIET_FROM = '21:00';
const QUIET_TO = '08:00';

/** Tells verified chats of the booking's phone number what the reception did with it, and reminds them of the visit. */
@Injectable()
export class BookingNotices {
  private readonly logger = new Logger('TelegramBot');
  private reminding = false;

  constructor(
    private readonly appointments: AppointmentsService,
    private readonly patients: PatientBookingService,
    private readonly data: BotDataService,
    private readonly settings: SettingsService,
    private readonly branches: BranchDirectory,
  ) {}

  async changed(bot: Pick<Bot, 'api'>, change: AppointmentChange): Promise<void> {
    const a = await this.appointments.findOne(change.id);
    if (a.startsAt <= new Date()) return;
    const open = change.kind !== 'CANCELLED';
    const sent = await this.send(bot, a, CHANGE_TEXT[change.kind], open ? ['cancel'] : []);
    if (sent && open) await this.patients.skipPassed(a);
  }

  async remind(bot: Pick<Bot, 'api'>, now = new Date()): Promise<void> {
    if (this.reminding) return;
    this.reminding = true;
    try {
      const time = timeInTz(await this.settings.getTimezone(), now);
      const quiet = time >= QUIET_FROM || time < QUIET_TO;
      for (const r of await this.patients.due(now)) {
        if (r.kind === 'DAY' && quiet) continue;
        // claimed before sending: a crash loses one reminder instead of repeating it
        if (!(await this.patients.claim(r))) continue;
        const a = await this.appointments.findOne(r.id);
        const sent = await this.send(bot, a, r.kind === 'DAY' ? 'remindDay' : 'remindHours', a.confirmedAt ? ['cancel'] : ['come', 'cancel']);
        if (sent) await this.patients.markSent(r);
      }
    } catch (err) {
      this.logger.warn(`Appointment reminders failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.reminding = false;
    }
  }

  /** The clinic phone and the address in the message are those of the booking's branch. */
  private send(bot: Pick<Bot, 'api'>, a: AppointmentView, heading: BotTextKey, buttons: ('come' | 'cancel')[]): Promise<boolean> {
    return runInBranch(a.branchId, () => this.sendInBranch(bot, a, heading, buttons));
  }

  private async sendInBranch(bot: Pick<Bot, 'api'>, a: AppointmentView, heading: BotTextKey, buttons: ('come' | 'cancel')[]): Promise<boolean> {
    const chats = await this.data.chatsForPhone(a.contactPhone);
    if (!chats.length) return false;
    const { phone } = await this.settings.getAll();
    const tz = await this.settings.getTimezone();
    const place = await this.branches.placeOf(a.branchId);
    let sent = false;
    for (const chat of chats) {
      const lang = chat.language;
      const keyboard = new InlineKeyboard();
      if (buttons.includes('come')) keyboard.text(botText(lang, 'btnWillCome'), `ap:come:${a.id}`);
      if (buttons.includes('cancel')) keyboard.text(botText(lang, 'btnCancelBooking'), `ap:ask:${a.id}`);
      try {
        await bot.api.sendMessage(chat.chatId, `${botText(lang, heading, { clinicPhone: phone })}\n\n${bookingCard(lang, a, tz, place)}`, { reply_markup: keyboard });
        sent = true;
      } catch (err) {
        // 403: the user blocked the bot
        if (err instanceof GrammyError && err.error_code === 403) await this.data.markInactive(chat.id);
        this.logger.warn(`Appointment notice not sent to chat ${chat.chatId}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return sent;
  }
}
