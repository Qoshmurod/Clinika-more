import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Bot, GrammyError, InlineKeyboard, InputFile } from 'grammy';
import * as QRCode from 'qrcode';
import { Subscription } from 'rxjs';
import { DataSource, In } from 'typeorm';
import { runAsSystem } from '../../common/branch-scope/branch-scope';
import { AppConfig } from '../../config/configuration';
import { AppointmentEvents } from '../appointments/appointment.events';
import { Department } from '../departments/entities/department.entity';
import { LabResultsService } from '../lab-results/lab-results.service';
import { LabResultEvents, RetractedResult } from '../lab-results/lab-result.events';
import { LabSamplesService } from '../lab-samples/lab-samples.service';
import { RejectedSampleEvent, SampleEvents } from '../lab-samples/sample.events';
import { SettingsService } from '../settings/settings.service';
import { BotDataService } from './bot-data.service';
import { BotConversation } from './bot-conversation';
import { BookingConversation } from './booking-conversation';
import { BookingNotices } from './booking-notices';
import { BotSessionStore } from './bot-session.store';
import { botText } from './bot.texts';
import type { BotLang } from './entities/telegram-chat.entity';

export interface TelegramBotStatus {
  /** A token is configured. */
  enabled: boolean;
  /** Connected to Telegram (getMe succeeded); `username` is known. */
  running: boolean;
  username: string | null;
}

export interface ReceiptInvite {
  url: string;
  /** PNG data URL of `url`. */
  qr: string;
}

const RESTART_DELAY_MS = 30_000;
const BOT_TOKEN_FORMAT = /^\d+:[\w-]{30,}$/;
const SWEEP_INTERVAL_MS = 5 * 60_000;
const REMINDER_INTERVAL_MS = 5 * 60_000;

const errorText = (err: unknown): string => (err instanceof GrammyError ? `${err.error_code} ${err.description}` : err instanceof Error ? err.message : String(err));

/**
 * Runs the lab results bot (long polling, so no public URL is needed) when TELEGRAM_BOT_TOKEN is set, and delivers new
 * results, booking notices and reminders to verified chats. Nothing here may fail an HTTP request or the app start: errors are logged and retried.
 */
@Injectable()
export class TelegramBotService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('TelegramBot');
  private readonly conversation: BotConversation;
  private bot: Bot | null = null;
  private username: string | null = null;
  private stopping = false;
  private readonly subscriptions: Subscription[] = [];
  private sweepTimer: NodeJS.Timeout | null = null;
  private reminderTimer: NodeJS.Timeout | null = null;
  private qrCache: ReceiptInvite | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly data: BotDataService,
    private readonly settings: SettingsService,
    private readonly events: LabResultEvents,
    private readonly dataSource: DataSource,
    private readonly sampleEvents: SampleEvents,
    private readonly samples: LabSamplesService,
    private readonly labResults: LabResultsService,
    private readonly appointmentEvents: AppointmentEvents,
    private readonly bookingNotices: BookingNotices,
    sessions: BotSessionStore,
    booking: BookingConversation,
  ) {
    this.conversation = new BotConversation(data, settings, sessions, booking);
  }

  onApplicationBootstrap(): void {
    const token = this.config.getOrThrow<AppConfig>('app').telegram.botToken;
    if (!token) {
      this.logger.log('TELEGRAM_BOT_TOKEN is not set — the lab results bot is off');
      return;
    }
    if (!BOT_TOKEN_FORMAT.test(token)) {
      this.logger.error('TELEGRAM_BOT_TOKEN does not look like a @BotFather token (123456789:AA…) — the lab results bot is off');
      return;
    }
    const bot = new Bot(token);
    // A chat belongs to a phone number, not to a branch: the patient gets the results of every branch
    bot.use((_ctx, next) => runAsSystem(next));
    this.conversation.register(bot);
    bot.catch((err) => this.logger.error(`Update ${err.ctx.update.update_id} failed: ${errorText(err.error)}`));
    this.bot = bot;
    this.subscriptions.push(
      this.events.onCreated((id) => runAsSystem(() => this.deliver(id))),
      this.events.onDeleted((r) => this.retract(r)),
      this.sampleEvents.onRejected((e) => this.notifyRejected(e)),
      this.appointmentEvents.onChange((c) => runAsSystem(() => this.bookingNotices.changed(bot, c))),
    );
    this.sweepTimer = setInterval(() => this.conversation.sweep(), SWEEP_INTERVAL_MS);
    this.sweepTimer.unref();
    this.reminderTimer = setInterval(() => void runAsSystem(() => this.bookingNotices.remind(bot)), REMINDER_INTERVAL_MS);
    this.reminderTimer.unref();
    this.logger.log('Lab results bot: connecting to Telegram…');
    void this.run(bot);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    this.subscriptions.forEach((s) => s.unsubscribe());
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    if (this.reminderTimer) clearInterval(this.reminderTimer);
    if (this.bot?.isRunning()) await this.bot.stop().catch(() => undefined);
  }

  status(): TelegramBotStatus {
    return { enabled: !!this.bot, running: !!this.username, username: this.username };
  }

  /** Bot link + QR for a receipt that has a service of a result-issuing department; null otherwise or while the bot is off. */
  async receiptInvite(departmentIds: string[]): Promise<ReceiptInvite | null> {
    if (!this.username || !departmentIds.length) return null;
    const issues = await this.dataSource.getRepository(Department).exists({ where: { id: In(departmentIds), issuesResults: true } });
    if (!issues) return null;
    const url = `https://t.me/${this.username}?start=receipt`;
    if (this.qrCache?.url !== url) {
      this.qrCache = { url, qr: await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 1, width: 240 }) };
    }
    return this.qrCache;
  }

  /** Polls until the app stops; restarts after a conflict (another process with the same token) or a lost connection. */
  private async run(bot: Bot): Promise<void> {
    while (!this.stopping) {
      try {
        await bot.start({
          allowed_updates: ['message', 'callback_query'],
          onStart: (me) => {
            this.username = me.username;
            this.qrCache = null;
            this.logger.log(`Lab results bot @${me.username} is running`);
          },
        });
        return;
      } catch (err) {
        if (err instanceof GrammyError && err.error_code === 401) {
          this.logger.error('Telegram rejected TELEGRAM_BOT_TOKEN (401) — the lab results bot is off until the token is fixed');
          this.username = null;
          return;
        }
        this.logger.warn(`Bot polling stopped (${errorText(err)}); retrying in ${RESTART_DELAY_MS / 1000} s`);
        await new Promise((resolve) => setTimeout(resolve, RESTART_DELAY_MS).unref());
      }
    }
  }

  /** A payment became fully paid: its visits' released results that waited for it go out now, by the bot and by SMS (fire and forget). */
  deliverPaid(paymentId: string): void {
    void runAsSystem(async () => {
      for (const id of await this.labResults.releasedOfPayment(paymentId)) this.events.emitCreated(id);
    }).catch((err: unknown) => this.logger.warn(`Paid results of payment ${paymentId} not delivered: ${errorText(err)}`));
  }

  /** Sends a new result to every active chat verified with the patient's current phone — once per chat. */
  private async deliver(resultId: string): Promise<void> {
    const bot = this.bot;
    if (!bot) return;
    const chats = await this.data.chatsForResult(resultId);
    if (!chats.length) return;
    // not paid yet: `deliverPaid` sends it once the payment is complete
    if ((await this.labResults.unpaid([resultId])).has(resultId)) return;
    const file = await this.data.resultFile(resultId);
    if (!file) return;
    for (const chat of chats) {
      if (!(await this.data.claimDelivery(resultId, chat.id))) continue;
      try {
        const caption = await this.conversation.caption(chat.language, file, botText(chat.language, 'newResult'));
        const message = await bot.api.sendDocument(chat.chatId, new InputFile(file.data, file.fileName), { caption });
        await this.data.finishDelivery(resultId, chat.id, { messageIds: [message.message_id] });
        await this.askFeedback(bot, chat, file);
      } catch (err) {
        // 403: the user blocked the bot — stop sending there until they press /start again
        if (err instanceof GrammyError && err.error_code === 403) await this.data.markInactive(chat.id);
        await this.data.finishDelivery(resultId, chat.id, { error: errorText(err) });
        this.logger.warn(`Result ${resultId} not delivered to chat ${chat.chatId}: ${errorText(err)}`);
      }
    }
  }

  /** 1-5 stars after a delivered result: when switched on, once a day per chat at most. Never fails the delivery. */
  private async askFeedback(bot: Bot, chat: { id: string; chatId: number; language: BotLang | null }, file: { id: string; patientId: string; title: string }): Promise<void> {
    try {
      const s = await this.settings.getAll();
      if (!s.feedbackEnabled || (await this.data.feedbackAskedRecently(chat.id))) return;
      if (!(await this.data.recordFeedbackAsk(file.id, chat.id, file.patientId, file.title))) return;
      const keyboard = new InlineKeyboard();
      for (let n = 1; n <= 5; n += 1) keyboard.text(`${n} ⭐`, `fb:${file.id}:${n}`);
      await bot.api.sendMessage(chat.chatId, botText(chat.language, 'feedbackAsk', { hospital: s.hospitalName }), { reply_markup: keyboard });
    } catch (err) {
      this.logger.warn(`Feedback request not sent to chat ${chat.chatId}: ${errorText(err)}`);
    }
  }

  /** Asks the patient (verified chats only) to come and give a new sample. */
  private async notifyRejected(event: RejectedSampleEvent): Promise<void> {
    const bot = this.bot;
    if (!bot) return;
    // Read before leaving the branch: the patient must come back to this branch, so its phone goes into the message
    const s = await this.settings.getAll();
    const { chats, patientName } = await runAsSystem(() => this.data.chatsForPatient(event.patientId));
    if (!chats.length) return;
    let sent = false;
    for (const chat of chats) {
      const text = botText(chat.language, 'sampleRejected', { patient: patientName, type: event.sampleType, reason: event.reason, clinicPhone: s.phone });
      try {
        await bot.api.sendMessage(chat.chatId, text);
        sent = true;
      } catch (err) {
        if (err instanceof GrammyError && err.error_code === 403) await this.data.markInactive(chat.id);
        this.logger.warn(`Rejection notice not sent to chat ${chat.chatId}: ${errorText(err)}`);
      }
    }
    if (sent) await this.samples.markRejectionNotified(event.sampleId);
  }

  /** Deletes the sent message; when Telegram no longer allows it (older than 48 h), tells the chat instead. */
  private async retract(result: RetractedResult): Promise<void> {
    const bot = this.bot;
    if (!bot) return;
    for (const d of result.deliveries) {
      let deleted = true;
      for (const messageId of d.messageIds) {
        deleted = (await bot.api.deleteMessage(d.chatId, messageId).catch(() => false)) && deleted;
      }
      if (!deleted) {
        await bot.api.sendMessage(d.chatId, botText(d.language, 'retracted', { title: result.title })).catch((err: unknown) => {
          this.logger.warn(`Retraction notice not sent to chat ${d.chatId}: ${errorText(err)}`);
        });
      }
    }
  }
}
