import { HttpException, Injectable } from '@nestjs/common';
import { InlineKeyboard } from 'grammy';
import { runAsSystem, runInBranch } from '../../common/branch-scope/branch-scope';
import { fullName } from '../../common/utils/person.util';
import { dateInTz } from '../../common/utils/time.util';
import { AppointmentsService } from '../appointments/appointments.service';
import { BookableDoctor, BookingCalendarService, DaySlots } from '../appointments/booking-calendar.service';
import { MAX_ONLINE_BOOKINGS, PatientBookingService } from '../appointments/patient-booking.service';
import { BranchDirectory } from '../branches/branch-directory.service';
import { Branch } from '../branches/entities/branch.entity';
import { SettingsService } from '../settings/settings.service';
import type { PrivateContext } from './bot-conversation';
import { BotDataService } from './bot-data.service';
import { BookingDraft, BotSessionStore } from './bot-session.store';
import { botText } from './bot.texts';
import { bookingCard, dayLabel, parsePersonName } from './domain/booking-format';
import { SlidingWindowLimiter } from './domain/rate-limiter';
import { TelegramChat } from './entities/telegram-chat.entity';

const MINUTE = 60_000;
/** Telegram allows 100 buttons under a message. */
const MAX_BUTTONS = 90;
const DAYS_SHOWN = 14;
const TIMES_PER_ROW = 4;

const errorCode = (e: unknown): string | null => {
  const body = e instanceof HttpException ? e.getResponse() : null;
  return body && typeof body === 'object' && 'code' in body ? String(body.code) : null;
};

/**
 * Booking in the bot: branch (when there is a choice) → doctor → day → time → who → confirm, and the patient's own
 * bookings. Buttons carry ids only; the chosen steps live in the session, and every action is checked again against the
 * chat's verified phone. The bot itself sees every branch; everything after the choice of the branch runs inside it, so the
 * patients offered by name and the clinic phone are those of that branch.
 *
 * Callback data: `bk:<step>:<value>` while booking, `ap:<action>:<appointment id>` for an existing booking.
 */
@Injectable()
export class BookingConversation {
  private readonly steps = new SlidingWindowLimiter([{ windowMs: 10 * MINUTE, max: 80 }]);
  /** Also stops booking and cancelling over and over. */
  private readonly made = new SlidingWindowLimiter([{ windowMs: 24 * 60 * MINUTE, max: 8 }]);

  constructor(
    private readonly calendar: BookingCalendarService,
    private readonly appointments: AppointmentsService,
    private readonly patients: PatientBookingService,
    private readonly data: BotDataService,
    private readonly settings: SettingsService,
    private readonly sessions: BotSessionStore,
    private readonly branches: BranchDirectory,
  ) {}

  sweep(): void {
    this.steps.sweep();
    this.made.sweep();
  }

  /** At least one doctor can be booked online: the menu shows the booking buttons. */
  async isOpen(): Promise<boolean> {
    return (await this.openBranches()).length > 0;
  }

  async start(ctx: PrivateContext, chat: TelegramChat): Promise<void> {
    this.sessions.setBooking(ctx.chat.id, {});
    // the empty draft waits for the phone number
    if (!chat.phone) return;
    await this.askBranch(ctx, chat);
  }

  async list(ctx: PrivateContext, chat: TelegramChat): Promise<void> {
    if (!chat.phone) {
      await ctx.reply(botText(chat.language, 'notLinked'));
      return;
    }
    const rows = await this.appointments.upcomingByPhone(chat.phone);
    if (!rows.length) {
      await ctx.reply(botText(chat.language, 'noBookings'));
      return;
    }
    const tz = await this.settings.getTimezone();
    for (const a of rows) {
      await ctx.reply(bookingCard(chat.language, a, tz, await this.branches.placeOf(a.branchId)), { reply_markup: new InlineKeyboard().text(botText(chat.language, 'btnCancelBooking'), `ap:ask:${a.id}`) });
    }
  }

  /** The typed name of the person to book; false when no name was asked for. */
  async onName(ctx: PrivateContext, chat: TelegramChat, text: string): Promise<boolean> {
    const draft = this.sessions.booking(ctx.chat.id);
    if (!draft?.askingName || !draft.branchId) return false;
    const name = parsePersonName(text);
    if (!name) {
      await ctx.reply(botText(chat.language, 'bookBadName'));
      return true;
    }
    await runInBranch(draft.branchId, () => this.askConfirm(ctx, chat, { ...draft, askingName: false, patientId: null, name }));
    return true;
  }

  async onCallback(ctx: PrivateContext, chat: TelegramChat, kind: 'bk' | 'ap', step = '', value = ''): Promise<void> {
    if (!this.steps.hit(String(ctx.from.id))) {
      await ctx.answerCallbackQuery({ text: botText(chat.language, 'tooMany') });
      return;
    }
    await ctx.answerCallbackQuery();
    if (kind === 'ap') await this.onOwnBooking(ctx, chat, step, value);
    else await this.onStep(ctx, chat, step, value);
  }

  // ---- booking ----

  private async onStep(ctx: PrivateContext, chat: TelegramChat, step: string, value: string): Promise<void> {
    const draft = this.sessions.booking(ctx.chat.id);
    if (!draft || !chat.phone) {
      await this.show(ctx, botText(chat.language, 'bookExpired'));
      return;
    }
    if (step === 'br' || step === 'brs' || !draft.branchId) {
      const branch = step === 'br' ? (await this.openBranches()).find((b) => b.id === value) : undefined;
      if (branch) await this.askDoctor(ctx, chat, branch.id, true);
      else await this.askBranch(ctx, chat, true);
      return;
    }
    const { branchId } = draft;
    await runInBranch(branchId, () => this.onBranchStep(ctx, chat, { ...draft, branchId }, step, value));
  }

  private async onBranchStep(ctx: PrivateContext, chat: TelegramChat, draft: BookingDraft & { branchId: string }, step: string, value: string): Promise<void> {
    switch (step) {
      case 'docs':
        await this.askDoctor(ctx, chat, draft.branchId, true);
        return;
      case 'doc':
        await this.askDay(ctx, chat, { branchId: draft.branchId, doctorId: value });
        return;
      case 'day':
        await this.askTime(ctx, chat, draft, value);
        return;
      case 'time':
        await this.askWho(ctx, chat, { ...draft, startsAt: new Date(Number(value) * MINUTE) });
        return;
      case 'who':
        await this.chooseWho(ctx, chat, draft, value);
        return;
      case 'ok':
        await this.save(ctx, chat, draft);
        return;
      case 'no':
        this.sessions.clearBooking(ctx.chat.id);
        await this.show(ctx, botText(chat.language, 'bookDropped'));
        return;
      default:
    }
  }

  /** Open branches with a doctor who takes online bookings, in the order of the branch list. */
  private async openBranches(): Promise<Branch[]> {
    const withDoctors = new Set((await this.calendar.doctors({ online: true })).map((d) => d.branchId));
    return (await this.branches.active()).filter((b) => withDoctors.has(b.id));
  }

  /** Nothing to ask when only one branch takes bookings. */
  private async askBranch(ctx: PrivateContext, chat: TelegramChat, edit = false): Promise<void> {
    const open = await this.openBranches();
    if (open.length === 1) {
      await this.askDoctor(ctx, chat, open[0].id, edit);
      return;
    }
    if (!open.length) {
      this.sessions.clearBooking(ctx.chat.id);
      await ctx.reply(botText(chat.language, 'bookOff', { clinicPhone: await this.clinicPhone() }));
      return;
    }
    const keyboard = new InlineKeyboard();
    for (const b of open.slice(0, MAX_BUTTONS)) keyboard.text([b.name, b.address].filter(Boolean).join(', ').slice(0, 60), `bk:br:${b.id}`).row();
    const text = botText(chat.language, 'bookBranch');
    if (edit) await this.show(ctx, text, keyboard);
    else await ctx.reply(text, { reply_markup: keyboard });
  }

  private async askDoctor(ctx: PrivateContext, chat: TelegramChat, branchId: string, edit = false): Promise<void> {
    const doctors = await runInBranch(branchId, () => this.calendar.doctors({ online: true }));
    if (!doctors.length) {
      this.sessions.clearBooking(ctx.chat.id);
      await ctx.reply(botText(chat.language, 'bookOff', { clinicPhone: await runInBranch(branchId, () => this.clinicPhone()) }));
      return;
    }
    this.sessions.setBooking(ctx.chat.id, { branchId });
    const keyboard = new InlineKeyboard();
    for (const d of doctors.slice(0, MAX_BUTTONS)) keyboard.text(`${d.specialty}: ${d.name}`.slice(0, 60), `bk:doc:${d.id}`).row();
    if ((await runAsSystem(() => this.openBranches())).length > 1) keyboard.text(botText(chat.language, 'btnBack'), 'bk:brs');
    const text = botText(chat.language, 'bookDoctor');
    if (edit) await this.show(ctx, text, keyboard);
    else await ctx.reply(text, { reply_markup: keyboard });
  }

  private async askDay(ctx: PrivateContext, chat: TelegramChat, draft: BookingDraft): Promise<void> {
    const doctor = await this.doctor(draft.doctorId);
    if (!doctor) {
      await this.show(ctx, botText(chat.language, 'bookExpired'));
      return;
    }
    this.sessions.setBooking(ctx.chat.id, draft);
    const today = dateInTz(await this.settings.getTimezone());
    const days = (await this.calendar.freeDays(doctor.id, today, doctor.horizonDays + 1)).filter((d) => d.slots.length).slice(0, DAYS_SHOWN);
    const keyboard = new InlineKeyboard();
    for (const d of days) keyboard.text(dayLabel(chat.language, d.day), `bk:day:${d.day}`).row();
    keyboard.text(botText(chat.language, 'btnBack'), 'bk:docs');
    const text = days.length
      ? botText(chat.language, 'bookDay', { doctor: doctor.name })
      : botText(chat.language, 'bookNoDays', { doctor: doctor.name, clinicPhone: await this.clinicPhone() });
    await this.show(ctx, text, keyboard);
  }

  private async askTime(ctx: PrivateContext, chat: TelegramChat, draft: BookingDraft, day: string): Promise<void> {
    const doctor = await this.doctor(draft.doctorId);
    if (!doctor || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      await this.show(ctx, botText(chat.language, 'bookExpired'));
      return;
    }
    const [free]: DaySlots[] = await this.calendar.freeDays(doctor.id, day, 1);
    if (!free.slots.length) {
      await this.askDay(ctx, chat, { branchId: draft.branchId, doctorId: doctor.id });
      return;
    }
    const keyboard = new InlineKeyboard();
    free.slots.slice(0, MAX_BUTTONS).forEach((s, i) => {
      if (i && i % TIMES_PER_ROW === 0) keyboard.row();
      keyboard.text(s.time, `bk:time:${s.startsAt.getTime() / MINUTE}`);
    });
    keyboard.row().text(botText(chat.language, 'btnBack'), `bk:doc:${doctor.id}`);
    await this.show(ctx, botText(chat.language, 'bookTime', { doctor: doctor.name, day: dayLabel(chat.language, day) }), keyboard);
  }

  /** The patients registered with this number (a family may share it), or somebody new. */
  private async askWho(ctx: PrivateContext, chat: TelegramChat, draft: BookingDraft): Promise<void> {
    if (!draft.doctorId || Number.isNaN(draft.startsAt?.getTime())) {
      await this.show(ctx, botText(chat.language, 'bookExpired'));
      return;
    }
    this.sessions.setBooking(ctx.chat.id, draft);
    const own = await this.data.patientsByPhone(chat.phone);
    if (!own.length) {
      await this.chooseWho(ctx, chat, draft, 'new');
      return;
    }
    const keyboard = new InlineKeyboard();
    for (const p of own.slice(0, 20)) keyboard.text(fullName(p).slice(0, 60), `bk:who:${p.id}`).row();
    keyboard.text(botText(chat.language, 'btnOther'), 'bk:who:new');
    await this.show(ctx, botText(chat.language, 'bookWho'), keyboard);
  }

  private async chooseWho(ctx: PrivateContext, chat: TelegramChat, draft: BookingDraft, who: string): Promise<void> {
    if (who === 'new') {
      this.sessions.setBooking(ctx.chat.id, { ...draft, askingName: true });
      await this.show(ctx, botText(chat.language, 'bookName'));
      return;
    }
    // only a patient of this very number
    const patient = (await this.data.patientsByPhone(chat.phone)).find((p) => p.id === who);
    if (!patient) {
      await this.show(ctx, botText(chat.language, 'bookExpired'));
      return;
    }
    await this.askConfirm(ctx, chat, { ...draft, askingName: false, patientId: patient.id, name: fullName(patient) }, true);
  }

  private async askConfirm(ctx: PrivateContext, chat: TelegramChat, draft: BookingDraft, edit = false): Promise<void> {
    const doctor = await this.doctor(draft.doctorId);
    if (!doctor || !draft.startsAt || !draft.name) {
      await this.show(ctx, botText(chat.language, 'bookExpired'), undefined, edit);
      return;
    }
    this.sessions.setBooking(ctx.chat.id, draft);
    const card = bookingCard(chat.language, { doctor, startsAt: draft.startsAt, contactName: draft.name }, await this.settings.getTimezone(), await this.place(draft.branchId));
    const keyboard = new InlineKeyboard().text(botText(chat.language, 'btnConfirm'), 'bk:ok').text(botText(chat.language, 'btnDrop'), 'bk:no');
    await this.show(ctx, `${botText(chat.language, 'bookConfirm')}\n\n${card}`, keyboard, edit);
  }

  private async save(ctx: PrivateContext, chat: TelegramChat, draft: BookingDraft): Promise<void> {
    if (!draft.doctorId || !draft.startsAt || !draft.name || !chat.phone) {
      await this.show(ctx, botText(chat.language, 'bookExpired'));
      return;
    }
    if (!this.made.hit(String(ctx.from.id))) {
      await ctx.reply(botText(chat.language, 'tooMany'));
      return;
    }
    // a second tap on the button finds no draft
    this.sessions.clearBooking(ctx.chat.id);
    try {
      const a = await this.patients.book({ doctorId: draft.doctorId, startsAt: draft.startsAt, phone: chat.phone, patientId: draft.patientId ?? null, name: draft.name });
      await this.patients.skipPassed(a);
      const card = bookingCard(chat.language, a, await this.settings.getTimezone(), await this.branches.placeOf(a.branchId));
      await this.show(ctx, [botText(chat.language, 'bookDone'), card, botText(chat.language, 'bookDoneHint')].join('\n\n'));
    } catch (e) {
      const code = errorCode(e);
      if (code === 'SLOT_TAKEN') {
        await ctx.reply(botText(chat.language, 'bookTaken'));
        await this.askDay(ctx, chat, { branchId: draft.branchId, doctorId: draft.doctorId });
      } else if (code === 'TOO_MANY_BOOKINGS') {
        await this.show(ctx, botText(chat.language, 'bookLimit', { max: MAX_ONLINE_BOOKINGS, clinicPhone: await this.clinicPhone() }));
      } else if (e instanceof HttpException) {
        await this.show(ctx, botText(chat.language, 'bookOff', { clinicPhone: await this.clinicPhone() }));
      } else {
        throw e;
      }
    }
  }

  // ---- a booking the patient already has ----

  private async onOwnBooking(ctx: PrivateContext, chat: TelegramChat, action: string, id: string): Promise<void> {
    const a = chat.phone ? (await this.appointments.upcomingByPhone(chat.phone)).find((x) => x.id === id) : undefined;
    if (!a || !chat.phone) {
      await this.show(ctx, botText(chat.language, 'bookingGone'));
      return;
    }
    const card = bookingCard(chat.language, a, await this.settings.getTimezone(), await this.branches.placeOf(a.branchId));
    const lang = chat.language;
    switch (action) {
      case 'ask':
        await this.show(ctx, `${card}\n\n${botText(lang, 'cancelAsk')}`, new InlineKeyboard().text(botText(lang, 'btnYesCancel'), `ap:cancel:${id}`).text(botText(lang, 'btnKeep'), `ap:keep:${id}`));
        return;
      case 'keep':
        await this.show(ctx, card, new InlineKeyboard().text(botText(lang, 'btnCancelBooking'), `ap:ask:${id}`));
        return;
      case 'cancel':
      case 'come': {
        const { phone } = chat;
        const done = await runInBranch(a.branchId, () => this.appointments.answerByPhone(id, phone, action === 'cancel' ? 'CANCEL' : 'CONFIRM'));
        const text = !done ? 'bookingGone' : action === 'cancel' ? 'cancelDone' : 'confirmDone';
        const again = done && action === 'come' ? new InlineKeyboard().text(botText(lang, 'btnCancelBooking'), `ap:ask:${id}`) : undefined;
        await this.show(ctx, done ? `${card}\n\n${botText(lang, text)}` : botText(lang, text), again);
        return;
      }
      default:
    }
  }

  // ---- helpers ----

  private async doctor(id: string | undefined): Promise<BookableDoctor | undefined> {
    return id ? (await this.calendar.doctors({ online: true })).find((d) => d.id === id) : undefined;
  }

  private async place(branchId: string | undefined): Promise<string | null> {
    return branchId ? this.branches.placeOf(branchId) : null;
  }

  private async clinicPhone(): Promise<string> {
    return (await this.settings.getAll()).phone;
  }

  /** Replaces the message of the pressed button, so one booking stays one message; else sends a new one. */
  private async show(ctx: PrivateContext, text: string, keyboard?: InlineKeyboard, edit = true): Promise<void> {
    if (edit && ctx.callbackQuery) {
      const edited = await ctx.editMessageText(text, { reply_markup: keyboard }).then(
        () => true,
        () => false,
      );
      if (edited) return;
    }
    await ctx.reply(text, { reply_markup: keyboard });
  }
}
