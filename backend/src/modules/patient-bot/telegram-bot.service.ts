import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Bot, InlineKeyboard, InputFile } from 'grammy';
import * as QRCode from 'qrcode';
import { Subscription } from 'rxjs';
import { DataSource, In } from 'typeorm';
import { runAsSystem } from '../../common/branch-scope/branch-scope';
import { isChatGone, PollingBot, PollingBotStatus, telegramErrorText } from '../../common/telegram/polling-bot';
import { AppConfig } from '../../config/configuration';
import { AppointmentEvents } from '../appointments/appointment.events';
import { BranchDirectory } from '../branches/branch-directory.service';
import { Department } from '../departments/entities/department.entity';
import { LabResultsService } from '../lab-results/lab-results.service';
import { LabResultEvents, RetractedResult } from '../lab-results/lab-result.events';
import { LabSamplesService } from '../lab-samples/lab-samples.service';
import { RejectedSampleEvent, SampleEvents } from '../lab-samples/sample.events';
import { CalledTicket, QueueEvents } from '../queues/queue.events';
import { QueuesService } from '../queues/queues.service';
import { SettingsService } from '../settings/settings.service';
import { BotDataService } from './bot-data.service';
import { BotConversation } from './bot-conversation';
import { BookingConversation } from './booking-conversation';
import { BookingNotices } from './booking-notices';
import { BotSessionStore } from './bot-session.store';
import { botText } from './bot.texts';
import type { BotLang } from './entities/telegram-chat.entity';

export interface ReceiptInvite {
  url: string;
  /** PNG data URL of `url`. */
  qr: string;
}

const SWEEP_INTERVAL_MS = 5 * 60_000;
const REMINDER_INTERVAL_MS = 5 * 60_000;

/**
 * Runs the patient bot when TELEGRAM_BOT_TOKEN is set, and delivers new results, booking notices, reminders and queue
 * calls to verified chats. Nothing here may fail an HTTP request or the app start: errors are logged and retried.
 */
@Injectable()
export class TelegramBotService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('TelegramBot');
  private readonly conversation: BotConversation;
  private readonly polling = new PollingBot(this.logger, 'TELEGRAM_BOT_TOKEN', 'patient bot');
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
    private readonly queueEvents: QueueEvents,
    sessions: BotSessionStore,
    booking: BookingConversation,
    queues: QueuesService,
    branches: BranchDirectory,
  ) {
    this.conversation = new BotConversation(data, settings, sessions, booking, queues, branches);
  }

  onApplicationBootstrap(): void {
    const bot = this.polling.create(this.config.getOrThrow<AppConfig>('app').telegram.botToken);
    if (!bot) return;
    // A chat belongs to a phone number, not to a branch: the patient gets the results of every branch
    bot.use((_ctx, next) => runAsSystem(next));
    this.conversation.register(bot);
    this.subscriptions.push(
      this.events.onCreated((id) => runAsSystem(() => this.deliver(id))),
      this.events.onDeleted((r) => this.retract(r)),
      this.sampleEvents.onRejected((e) => this.notifyRejected(e)),
      this.queueEvents.onCalled((c) => runAsSystem(() => this.notifyCalled(c))),
      this.appointmentEvents.onChange((c) => runAsSystem(() => this.bookingNotices.changed(bot, c))),
    );
    this.sweepTimer = setInterval(() => this.conversation.sweep(), SWEEP_INTERVAL_MS);
    this.sweepTimer.unref();
    this.reminderTimer = setInterval(() => void runAsSystem(() => this.bookingNotices.remind(bot)), REMINDER_INTERVAL_MS);
    this.reminderTimer.unref();
    this.polling.start();
  }

  async onModuleDestroy(): Promise<void> {
    this.subscriptions.forEach((s) => s.unsubscribe());
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    if (this.reminderTimer) clearInterval(this.reminderTimer);
    await this.polling.stop();
  }

  status(): PollingBotStatus {
    return this.polling.status();
  }

  /** Bot link + QR for a receipt that has a service of a result-issuing department; null otherwise or while the bot is off. */
  async receiptInvite(departmentIds: string[]): Promise<ReceiptInvite | null> {
    const { username } = this.polling.status();
    if (!username || !departmentIds.length) return null;
    const issues = await this.dataSource.getRepository(Department).exists({ where: { id: In(departmentIds), issuesResults: true } });
    if (!issues) return null;
    const url = `https://t.me/${username}?start=receipt`;
    if (this.qrCache?.url !== url) {
      this.qrCache = { url, qr: await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 1, width: 240 }) };
    }
    return this.qrCache;
  }

  /** A payment became fully paid: its visits' released results that waited for it go out now, by the bot and by SMS (fire and forget). */
  deliverPaid(paymentId: string): void {
    void runAsSystem(async () => {
      for (const id of await this.labResults.releasedOfPayment(paymentId)) this.events.emitCreated(id);
    }).catch((err: unknown) => this.logger.warn(`Paid results of payment ${paymentId} not delivered: ${telegramErrorText(err)}`));
  }

  /** Sends a new result to every active chat verified with the patient's current phone — once per chat. */
  private async deliver(resultId: string): Promise<void> {
    const bot = this.polling.api;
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
        if (isChatGone(err)) await this.data.markInactive(chat.id);
        await this.data.finishDelivery(resultId, chat.id, { error: telegramErrorText(err) });
        this.logger.warn(`Result ${resultId} not delivered to chat ${chat.chatId}: ${telegramErrorText(err)}`);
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
      this.logger.warn(`Feedback request not sent to chat ${chat.chatId}: ${telegramErrorText(err)}`);
    }
  }

  /** Asks the patient (verified chats only) to come and give a new sample. */
  private async notifyRejected(event: RejectedSampleEvent): Promise<void> {
    const bot = this.polling.api;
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
        if (isChatGone(err)) await this.data.markInactive(chat.id);
        this.logger.warn(`Rejection notice not sent to chat ${chat.chatId}: ${telegramErrorText(err)}`);
      }
    }
    if (sent) await this.samples.markRejectionNotified(event.sampleId);
  }

  /** "Your number is called" for a patient who waits outside the hall. The bot shows the number and the room, no name. */
  private async notifyCalled(ticket: CalledTicket): Promise<void> {
    const bot = this.polling.api;
    if (!bot) return;
    const { chats } = await this.data.chatsForPatient(ticket.patientId);
    for (const chat of chats) {
      try {
        await bot.api.sendMessage(chat.chatId, botText(chat.language, 'queueCalled', { number: ticket.ticketNumber, room: ticket.roomNumber ?? '—' }));
      } catch (err) {
        if (isChatGone(err)) await this.data.markInactive(chat.id);
        this.logger.warn(`Queue call not sent to chat ${chat.chatId}: ${telegramErrorText(err)}`);
      }
    }
  }

  /** Deletes the sent message; when Telegram no longer allows it (older than 48 h), tells the chat instead. */
  private async retract(result: RetractedResult): Promise<void> {
    const bot = this.polling.api;
    if (!bot) return;
    for (const d of result.deliveries) {
      let deleted = true;
      for (const messageId of d.messageIds) {
        deleted = (await bot.api.deleteMessage(d.chatId, messageId).catch(() => false)) && deleted;
      }
      if (!deleted) {
        await bot.api.sendMessage(d.chatId, botText(d.language, 'retracted', { title: result.title })).catch((err: unknown) => {
          this.logger.warn(`Retraction notice not sent to chat ${d.chatId}: ${telegramErrorText(err)}`);
        });
      }
    }
  }
}
