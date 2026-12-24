import { Logger } from '@nestjs/common';
import { Bot, Context, InlineKeyboard, InputFile, Keyboard } from 'grammy';
import { QueueStatus } from '../../common/constants/enums';
import { fullName } from '../../common/utils/person.util';
import { formatDate } from '../../common/utils/time.util';
import { BranchDirectory } from '../branches/branch-directory.service';
import { QueuesService } from '../queues/queues.service';
import { SettingsService } from '../settings/settings.service';
import { BookingConversation } from './booking-conversation';
import { AccessMethod, BotDataService, BotPatient, BotResultFile } from './bot-data.service';
import { BotSessionStore } from './bot-session.store';
import { botText, BotTextKey, buttonOf, isBotLang } from './bot.texts';
import { parseSearchQuery } from './domain/search-query';
import { SlidingWindowLimiter } from './domain/rate-limiter';
import { BotLang, TelegramChat } from './entities/telegram-chat.entity';

const PAGE_SIZE = 10;
const CAPTION_LIMIT = 1024;
const BUTTON_LABEL_LIMIT = 60;
const MINUTE = 60_000;
const MESSAGE_LIMIT = 4000;
const QUEUE_STATE_TEXT: Partial<Record<QueueStatus, BotTextKey>> = { [QueueStatus.CALLED]: 'queueCalledState', [QueueStatus.IN_PROGRESS]: 'queueInProgress', [QueueStatus.SKIPPED]: 'queueSkipped' };

/** Cards joined into as few messages as Telegram's length limit allows. */
export const joinWithin = (cards: string[], limit: number): string[] => {
  const out: string[] = [];
  for (const card of cards) {
    const last = out.at(-1);
    if (last !== undefined && last.length + card.length + 2 <= limit) out[out.length - 1] = `${last}\n\n${card}`;
    else out.push(card);
  }
  return out;
};

export type PrivateContext = Context & { chat: { id: number }; from: { id: number; username?: string } };

/** Verified chat (`linked`) or the patients of the chat's last search (`search`). */
type Scope = 'l' | 's';

export const patientLabel = (p: Pick<BotPatient, 'firstName' | 'lastName' | 'middleName'>): string => fullName(p);

/** "12.11.2026 · Umumiy qon tahlili · Karimov A." — one inline button per result. */
export const resultButtonLabel = (date: string, title: string, p: Pick<BotPatient, 'firstName' | 'lastName'>): string => {
  const who = `${p.lastName} ${p.firstName.charAt(0)}.`;
  const label = `${date} · ${title} · ${who}`;
  return label.length <= BUTTON_LABEL_LIMIT ? label : `${label.slice(0, BUTTON_LABEL_LIMIT - 1)}…`;
};

/** The bot's dialogue: language, verified contact, search, results list, sending files. */
export class BotConversation {
  private readonly logger = new Logger('TelegramBot');
  /** Typed searches: 5 per 10 minutes and 20 per day for one Telegram user — brute-forcing names stays slow. */
  private readonly searchLimiter = new SlidingWindowLimiter([
    { windowMs: 10 * MINUTE, max: 5 },
    { windowMs: 24 * 60 * MINUTE, max: 20 },
  ]);
  private readonly fileLimiter = new SlidingWindowLimiter([{ windowMs: 10 * MINUTE, max: 30 }]);

  constructor(
    private readonly data: BotDataService,
    private readonly settings: SettingsService,
    private readonly sessions: BotSessionStore,
    private readonly booking: BookingConversation,
    private readonly queue: QueuesService,
    private readonly branches: BranchDirectory,
  ) {}

  register(bot: Bot): void {
    const pm = bot.chatType('private');
    pm.command('start', (ctx) => this.onStart(ctx as PrivateContext));
    pm.on('message:contact', (ctx) => this.onContact(ctx as PrivateContext));
    pm.on('message:text', (ctx) => this.onText(ctx as PrivateContext));
    pm.on('callback_query:data', (ctx) => this.onCallback(ctx as PrivateContext));
    pm.on('message', (ctx) => this.onOther(ctx as PrivateContext));
  }

  sweep(): void {
    this.sessions.sweep();
    this.searchLimiter.sweep();
    this.fileLimiter.sweep();
    this.booking.sweep();
  }

  /** The caption of a result file (title, patient, date, laborant's note), within Telegram's 1024 characters. */
  async caption(lang: BotLang | null, file: BotResultFile, heading?: string): Promise<string> {
    const tz = await this.settings.getTimezone();
    const parts = [
      heading,
      botText(lang, 'resultCaption', { title: file.title, patient: patientLabel(file.patient), date: formatDate(file.createdAt, tz) }),
      file.note ? botText(lang, 'resultNote', { note: file.note }) : undefined,
    ].filter(Boolean);
    const text = parts.join('\n\n');
    return text.length <= CAPTION_LIMIT ? text : `${text.slice(0, CAPTION_LIMIT - 1)}…`;
  }

  private async onStart(ctx: PrivateContext): Promise<void> {
    const chat = await this.data.touchChat(ctx.from, ctx.chat.id);
    this.sessions.stopSearch(ctx.chat.id);
    if (!chat.language) {
      await this.askLanguage(ctx);
      return;
    }
    await this.welcome(ctx, chat);
  }

  private async onContact(ctx: PrivateContext): Promise<void> {
    const chat = await this.data.touchChat(ctx.from, ctx.chat.id);
    const contact = ctx.message!.contact!;
    // Only the user's own card proves the number belongs to them (a forwarded contact has another / no user_id).
    if (contact.user_id !== ctx.from.id) {
      await ctx.reply(botText(chat.language, 'notOwnContact'), { reply_markup: await this.menu(chat) });
      return;
    }
    const patients = await this.data.verifyPhone(chat, contact.phone_number);
    const pending = this.sessions.takePending(ctx.chat.id);
    const wantsBooking = !!this.sessions.booking(ctx.chat.id);
    this.sessions.clear(ctx.chat.id);
    if (wantsBooking) {
      await ctx.reply(botText(chat.language, 'phoneVerified'), { reply_markup: await this.menu(chat) });
      await this.booking.start(ctx, chat);
      return;
    }
    if (pending) {
      // The name search typed before the number was shared: now it can be checked against the number.
      await ctx.reply(botText(chat.language, 'contactVerified'), { reply_markup: await this.menu(chat) });
      await this.search(ctx, chat, pending, { counted: true });
      return;
    }
    if (!patients.length) {
      const clinicPhone = (await this.settings.getAll()).phone;
      await ctx.reply(botText(chat.language, 'linkedNoPatient', { clinicPhone }), { reply_markup: await this.menu(chat) });
      return;
    }
    await ctx.reply(botText(chat.language, 'linked', { names: patients.map(patientLabel).join(', ') }), { reply_markup: await this.menu(chat) });
    await this.showResults(ctx, chat, 'l', 0, { quietWhenEmpty: true });
  }

  private async onText(ctx: PrivateContext): Promise<void> {
    const chat = await this.data.touchChat(ctx.from, ctx.chat.id);
    const text = ctx.message!.text!;
    if (text.startsWith('/')) {
      await this.welcome(ctx, chat);
      return;
    }
    // the comment after a star rating (menu buttons still work as buttons)
    if (!buttonOf(text) && this.sessions.isAwaitingComment(ctx.chat.id)) {
      const feedbackId = this.sessions.takeComment(ctx.chat.id);
      if (feedbackId && (await this.data.commentFeedback(feedbackId, chat.id, text))) {
        await ctx.reply(botText(chat.language, 'feedbackSaved'), { reply_markup: await this.menu(chat) });
        return;
      }
    }
    const button = buttonOf(text);
    if (!button && (await this.booking.onName(ctx, chat, text))) return;
    if (button) this.sessions.clearBooking(ctx.chat.id);
    switch (button) {
      case 'book':
        this.sessions.stopSearch(ctx.chat.id);
        // a chat without a number gets the button that shares it
        if (!chat.phone) await ctx.reply(botText(chat.language, 'bookNeedContact'), { reply_markup: await this.menu(chat) });
        await this.booking.start(ctx, chat);
        return;
      case 'myBookings':
        await this.booking.list(ctx, chat);
        return;
      case 'myQueue':
        await this.showQueue(ctx, chat);
        return;
      case 'branches':
        await this.showBranches(ctx, chat);
        return;
      case 'myResults':
        this.sessions.stopSearch(ctx.chat.id);
        if (!chat.phoneTail) await ctx.reply(botText(chat.language, 'notLinked'), { reply_markup: await this.menu(chat) });
        else await this.showResults(ctx, chat, 'l', 0);
        return;
      case 'search':
        if (!(await this.searchEnabled())) {
          await ctx.reply(botText(chat.language, 'searchDisabled'), { reply_markup: await this.menu(chat) });
          return;
        }
        this.sessions.startSearch(ctx.chat.id);
        await ctx.reply(botText(chat.language, 'searchPrompt'));
        return;
      case 'language':
        await this.askLanguage(ctx);
        return;
      case 'logout':
        await this.data.unlink(chat);
        this.sessions.clear(ctx.chat.id);
        await ctx.reply(botText(chat.language, 'loggedOut'), { reply_markup: await this.menu(chat) });
        return;
      default:
        break;
    }
    // A typed name + year or phone number is a search even without pressing the button first.
    const looksLikeQuery = parseSearchQuery(text).kind !== 'invalid';
    if ((this.sessions.isSearching(ctx.chat.id) || looksLikeQuery) && (await this.searchEnabled())) {
      await this.search(ctx, chat, text);
      return;
    }
    await this.welcome(ctx, chat);
  }

  private async onOther(ctx: PrivateContext): Promise<void> {
    const chat = await this.data.touchChat(ctx.from, ctx.chat.id);
    await this.welcome(ctx, chat);
  }

  private async onCallback(ctx: PrivateContext): Promise<void> {
    const chat = await this.data.touchChat(ctx.from, ctx.chat.id);
    const payload = ctx.callbackQuery!.data!;
    const [kind, a, b] = payload.split(':');
    if (kind === 'lang' && isBotLang(a)) {
      await this.data.setLanguage(chat, a);
      await ctx.answerCallbackQuery({ text: botText(a, 'languageSet') });
      await this.welcome(ctx, chat);
      return;
    }
    if (kind === 'bk' || kind === 'ap') {
      await this.booking.onCallback(ctx, chat, kind, a, b);
      return;
    }
    if (kind === 'more' && (a === 'l' || a === 's')) {
      await ctx.answerCallbackQuery();
      await this.showResults(ctx, chat, a, Math.max(0, Number(b) || 0));
      return;
    }
    if (kind === 'res' && a) {
      await this.sendResult(ctx, chat, a);
      return;
    }
    if (kind === 'fb' && a && /^[1-5]$/.test(b ?? '')) {
      const stars = Number(b);
      const feedbackId = await this.data.rateFeedback(a, chat.id, stars);
      await ctx.answerCallbackQuery();
      if (!feedbackId) return;
      const skip = new InlineKeyboard().text(botText(chat.language, 'btnSkip'), 'fbskip');
      await ctx.editMessageText(botText(chat.language, 'feedbackRated', { stars: '⭐'.repeat(stars) }), { reply_markup: skip }).catch(() => undefined);
      this.sessions.expectComment(ctx.chat.id, feedbackId);
      return;
    }
    if (kind === 'fbskip') {
      this.sessions.takeComment(ctx.chat.id);
      await ctx.answerCallbackQuery({ text: botText(chat.language, 'feedbackSkipped') });
      await ctx.editMessageReplyMarkup().catch(() => undefined);
      return;
    }
    await ctx.answerCallbackQuery();
  }

  /**
   * Name + birth year search. Results open only for patients whose phone in the clinic is this chat's own verified
   * number: a chat without one is asked to share it first, and the typed query waits for it.
   */
  private async search(ctx: PrivateContext, chat: TelegramChat, text: string, opts: { counted?: boolean } = {}): Promise<void> {
    const query = parseSearchQuery(text);
    if (query.kind === 'phone') {
      // A typed number proves nothing; only Telegram's own contact card does.
      await ctx.reply(botText(chat.language, 'phoneUseButton'), { reply_markup: await this.menu(chat) });
      return;
    }
    if (query.kind === 'invalid') {
      await ctx.reply(botText(chat.language, 'searchBadFormat'));
      return;
    }
    if (!opts.counted && !this.searchLimiter.hit(String(ctx.from.id))) {
      await ctx.reply(botText(chat.language, 'tooMany'));
      return;
    }
    if (!chat.phone) {
      this.sessions.stopSearch(ctx.chat.id);
      this.sessions.setPending(ctx.chat.id, text);
      await ctx.reply(botText(chat.language, 'needContact'), { reply_markup: await this.menu(chat) });
      return;
    }
    const patients = await this.data.patientsByNameAndPhone(query.words, query.year, chat.phone);
    if (!patients.length) {
      // Same answer whether the name is unknown or belongs to another number: nothing leaks about other people.
      const clinicPhone = (await this.settings.getAll()).phone;
      await ctx.reply(botText(chat.language, 'searchNotFound', { clinicPhone }));
      return;
    }
    const method: AccessMethod = 'name-search';
    this.sessions.stopSearch(ctx.chat.id);
    this.sessions.grant(ctx.chat.id, { patientIds: patients.map((p) => p.id), method });
    await this.data.auditSearch(chat, method, patients);
    await ctx.reply(botText(chat.language, 'searchFound', { names: patients.map(patientLabel).join(', ') }), { reply_markup: await this.menu(chat) });
    await this.showResults(ctx, chat, 's', 0);
  }

  /** Patients this chat may see in `scope`: by its verified phone (recomputed now) or by its last search. */
  private async scopePatients(chat: TelegramChat, scope: Scope): Promise<string[] | null> {
    if (scope === 'l') return chat.phone ? (await this.data.patientsByPhone(chat.phone)).map((p) => p.id) : null;
    const grant = this.sessions.granted(chat.chatId);
    // The phone is checked again: a number changed in the clinic (or a logout) closes the search result too.
    return grant ? this.data.patientsWithPhone(grant.patientIds, chat.phone) : null;
  }

  private async showResults(ctx: PrivateContext, chat: TelegramChat, scope: Scope, offset: number, opts: { quietWhenEmpty?: boolean } = {}): Promise<void> {
    const patientIds = await this.scopePatients(chat, scope);
    if (!patientIds) {
      await ctx.reply(botText(chat.language, scope === 'l' ? 'notLinked' : 'accessExpired'), { reply_markup: await this.menu(chat) });
      return;
    }
    const { rows, total } = await this.data.results(patientIds, offset, PAGE_SIZE);
    if (!total) {
      if (!opts.quietWhenEmpty) await ctx.reply(botText(chat.language, scope === 'l' ? 'noResultsLinked' : 'noResults'));
      return;
    }
    const tz = await this.settings.getTimezone();
    const keyboard = new InlineKeyboard();
    for (const r of rows) keyboard.text(resultButtonLabel(formatDate(r.createdAt, tz), r.title, r.patient), `res:${r.id}`).row();
    if (offset + rows.length < total) keyboard.text(botText(chat.language, 'btnMore'), `more:${scope}:${offset + PAGE_SIZE}`);
    await ctx.reply(botText(chat.language, 'resultsHeader', { count: total }), { reply_markup: keyboard });
  }

  /** Today's tickets of the patients registered with the chat's own number. */
  private async showQueue(ctx: PrivateContext, chat: TelegramChat): Promise<void> {
    if (!chat.phone) {
      await ctx.reply(botText(chat.language, 'notLinked'), { reply_markup: await this.menu(chat) });
      return;
    }
    const places = await this.queue.placesOf((await this.data.patientsByPhone(chat.phone)).map((p) => p.id));
    if (!places.length) {
      await ctx.reply(botText(chat.language, 'queueEmpty'));
      return;
    }
    const cards: string[] = [];
    for (const p of places) {
      const place = await this.branches.placeOf(p.branchId);
      const state = p.status === QueueStatus.WAITING ? botText(chat.language, p.ahead ? 'queueAhead' : 'queueNext', { count: p.ahead ?? 0 }) : botText(chat.language, QUEUE_STATE_TEXT[p.status] ?? 'queueCalledState');
      cards.push(`${place ? `📍 ${place}\n` : ''}${botText(chat.language, 'queueCard', { number: p.ticketNumber, department: p.departmentName, room: p.roomNumber ?? '—', state })}`);
    }
    await ctx.reply(cards.join('\n\n'));
  }

  /** Addresses, phones and working hours; the settings give each branch's own ones. */
  private async showBranches(ctx: PrivateContext, chat: TelegramChat): Promise<void> {
    const cards = await this.branches.forEachActive(async (branch) => {
      const s = await this.settings.getAll();
      return [`🏥 ${(await this.branches.currentName()) ? branch.name : s.hospitalName}`, s.address && `📍 ${s.address}`, s.phone && `📞 ${s.phone}`, `🕘 ${s.workingHours.start}–${s.workingHours.end}`].filter(Boolean).join('\n');
    });
    for (const text of joinWithin(cards, MESSAGE_LIMIT)) await ctx.reply(text);
  }

  private async sendResult(ctx: PrivateContext, chat: TelegramChat, resultId: string): Promise<void> {
    if (!this.fileLimiter.hit(String(ctx.from.id))) {
      await ctx.answerCallbackQuery({ text: botText(chat.language, 'tooMany') });
      return;
    }
    const file = /^[0-9a-f-]{36}$/i.test(resultId) ? await this.data.resultFile(resultId) : null;
    // Authorised by the verified phone first, else by this chat's last search; the button alone proves nothing.
    const linked = file && (await this.scopePatients(chat, 'l'))?.includes(file.patientId);
    const grant = file && !linked ? this.sessions.granted(chat.chatId) : null;
    const viaSearch = !!grant && !!file && (await this.scopePatients(chat, 's'))?.includes(file.patientId) === true;
    if (!file || (!linked && !viaSearch)) {
      await ctx.answerCallbackQuery();
      await ctx.reply(botText(chat.language, 'accessExpired'));
      return;
    }
    await ctx.answerCallbackQuery();
    try {
      await ctx.replyWithDocument(new InputFile(file.data, file.fileName), { caption: await this.caption(chat.language, file) });
    } catch (err) {
      this.logger.warn(`Result file not sent to chat ${chat.chatId}: ${err instanceof Error ? err.message : String(err)}`);
      await ctx.reply(botText(chat.language, 'fileFailed'));
      return;
    }
    if (viaSearch) await this.data.auditFileSent(chat, grant!.method, file);
  }

  private async welcome(ctx: PrivateContext, chat: TelegramChat): Promise<void> {
    if (!chat.language) {
      await this.askLanguage(ctx);
      return;
    }
    const s = await this.settings.getAll();
    // The patient types last name, first name and birth year; a result opens only when the patient's phone in the
    // clinic is the number they share through Telegram. With the search turned off, sharing the number is the only way.
    const searchFirst = s.telegramSearchEnabled;
    const lines = [
      botText(chat.language, 'welcome', { hospital: s.hospitalName }),
      searchFirst ? botText(chat.language, 'askName') : null,
      (await this.booking.isOpen()) ? botText(chat.language, 'menuBooking') : null,
      botText(chat.language, chat.phoneTail ? 'menuLinked' : searchFirst ? 'contactRequired' : 'welcomeContact'),
    ].filter(Boolean);
    if (searchFirst) this.sessions.startSearch(ctx.chat.id);
    await ctx.reply(lines.join('\n\n'), { reply_markup: await this.menu(chat) });
  }

  private async askLanguage(ctx: PrivateContext): Promise<void> {
    await ctx.reply(botText(null, 'chooseLanguage'), { reply_markup: new InlineKeyboard().text('🇺🇿 O‘zbekcha', 'lang:uz').text('🇷🇺 Русский', 'lang:ru') });
  }

  private async menu(chat: TelegramChat): Promise<Keyboard> {
    const lang = chat.language;
    const kb = new Keyboard();
    if (await this.searchEnabled()) kb.text(botText(lang, 'btnSearch'));
    if (chat.phoneTail) kb.text(botText(lang, 'btnMyResults'));
    else kb.requestContact(botText(lang, 'btnShareContact'));
    if (await this.booking.isOpen()) {
      kb.row().text(botText(lang, 'btnBook'));
      if (chat.phoneTail) kb.text(botText(lang, 'btnMyBookings'));
    }
    kb.row();
    if (chat.phoneTail) kb.text(botText(lang, 'btnMyQueue'));
    kb.text(botText(lang, 'btnBranches'));
    kb.row().text(botText(lang, 'btnLanguage'));
    if (chat.phoneTail) kb.text(botText(lang, 'btnLogout'));
    return kb.resized().persistent();
  }

  private async searchEnabled(): Promise<boolean> {
    return (await this.settings.getAll()).telegramSearchEnabled;
  }
}
