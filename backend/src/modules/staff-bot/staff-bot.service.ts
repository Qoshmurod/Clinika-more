import { ConflictException, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Bot, InlineKeyboard } from 'grammy';
import { Subscription } from 'rxjs';
import { runAsSystem, runInScope } from '../../common/branch-scope/branch-scope';
import { isChatGone, PollingBot, PollingBotStatus, telegramErrorText } from '../../common/telegram/polling-bot';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { dateInTz, timeInTz } from '../../common/utils/time.util';
import { AppConfig } from '../../config/configuration';
import { LabCriticalEvents, RaisedCritical } from '../lab-registers/lab-critical.events';
import { SettingsService } from '../settings/settings.service';
import { canOpen, hearsCritical } from './domain/staff-sections';
import { StaffBotConversation } from './staff-bot.conversation';
import { staffText } from './staff-bot.texts';
import { LinkedEmployee, StaffLinkService } from './staff-link.service';
import { StaffSectionsService } from './staff-sections.service';

const TICK_MS = 5 * 60_000;

export interface StaffBotView extends PollingBotStatus {
  /** The caller's own connection. */
  link: { username: string | null; linkedAt: Date; notify: boolean } | null;
}

/**
 * Runs the bot for employees when STAFF_BOT_TOKEN is set: their queue, bookings, today's report, laboratory and stock.
 * By itself it sends critical results and, after closing time, the day's report. Off or broken, it never disturbs the API.
 */
@Injectable()
export class StaffBotService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('StaffBot');
  private readonly polling = new PollingBot(this.logger, 'STAFF_BOT_TOKEN', 'staff bot');
  private readonly conversation: StaffBotConversation;
  private subscription: Subscription | null = null;
  private timer: NodeJS.Timeout | null = null;
  private reporting = false;
  private readonly appUrl: string;

  constructor(
    private readonly config: ConfigService,
    private readonly links: StaffLinkService,
    private readonly sections: StaffSectionsService,
    private readonly settings: SettingsService,
    private readonly criticalEvents: LabCriticalEvents,
  ) {
    this.conversation = new StaffBotConversation(links, sections);
    this.appUrl = config.getOrThrow<AppConfig>('app').publicAppUrl.replace(/\/+$/, '');
  }

  onApplicationBootstrap(): void {
    const { staffBot, telegram } = this.config.getOrThrow<AppConfig>('app');
    if (staffBot.botToken && staffBot.botToken === telegram.botToken) {
      this.logger.error('STAFF_BOT_TOKEN is the same as TELEGRAM_BOT_TOKEN: create a second bot in @BotFather — the staff bot is off');
      return;
    }
    const bot = this.polling.create(staffBot.botToken);
    if (!bot) return;
    this.register(bot);
    this.subscription = this.criticalEvents.onRaised((a) => this.tellCritical(bot, a));
    this.timer = setInterval(() => {
      this.conversation.sweep();
      void this.eveningReports(bot);
    }, TICK_MS);
    this.timer.unref();
    this.polling.start();
  }

  async onModuleDestroy(): Promise<void> {
    this.subscription?.unsubscribe();
    if (this.timer) clearInterval(this.timer);
    await this.polling.stop();
  }

  register(bot: Bot): void {
    // Who is writing is looked up over all branches; each page then runs in the employee's own scope
    bot.use((_ctx, next) => runAsSystem(next));
    this.conversation.register(bot);
  }

  async view(user: AuthUser): Promise<StaffBotView> {
    const link = await this.links.linkOf(user.id);
    return { ...this.polling.status(), link: link && { username: link.username, linkedAt: link.linkedAt, notify: link.notify } };
  }

  async invite(user: AuthUser): Promise<{ url: string; expiresAt: Date }> {
    const { username } = this.polling.status();
    if (!username) throw new ConflictException({ code: 'STAFF_BOT_OFF', message: 'The staff bot is not running' });
    const { code, expiresAt } = await this.links.issueCode(user.id);
    return { url: `https://t.me/${username}?start=${code}`, expiresAt };
  }

  disconnect(user: AuthUser, meta: RequestMeta): Promise<void> {
    return this.links.disconnect(user.id, meta);
  }

  /** Only the number and where to look: a name, a test or a value never leaves the clinic's system. */
  async tellCritical(bot: Pick<Bot, 'api'>, alert: RaisedCritical): Promise<void> {
    await runAsSystem(async () => {
      for (const e of await this.notified()) {
        if (!hearsCritical(e.user, alert)) continue;
        const { language } = e.link;
        await this.send(bot, e, staffText(language, 'critical', { reference: alert.reference }), new InlineKeyboard().url(staffText(language, 'open'), `${this.appUrl}/admin/laboratory?tab=critical`));
      }
    });
  }

  /** Once a day after closing time, to those who may see the daily report. A day without work is skipped. */
  async eveningReports(bot: Pick<Bot, 'api'>, now = new Date()): Promise<void> {
    if (this.reporting) return;
    this.reporting = true;
    try {
      await runAsSystem(async () => {
        for (const e of await this.notified()) {
          if (!canOpen(e.user, 'report')) continue;
          const text = await runInScope(e.scope, async () => {
            // closing time of the employee's own branch
            const { timezone, workingHours } = await this.settings.getAll();
            const due = timeInTz(timezone, now) >= workingHours.end && (await this.links.claimReport(e.user.id, dateInTz(timezone, now)));
            return due && !(await this.sections.quietDay(e.user)) ? this.sections.text('report', e.user, e.link.language) : null;
          });
          if (text) await this.send(bot, e, `${staffText(e.link.language, 'eveningReport')}\n\n${text}`);
        }
      });
    } catch (err) {
      this.logger.warn(`Evening reports failed: ${telegramErrorText(err)}`);
    } finally {
      this.reporting = false;
    }
  }

  private async notified(): Promise<LinkedEmployee[]> {
    const out: LinkedEmployee[] = [];
    for (const link of await this.links.allNotified()) {
      const e = await this.links.employee(link);
      if (typeof e !== 'string') out.push(e);
    }
    return out;
  }

  private async send(bot: Pick<Bot, 'api'>, e: LinkedEmployee, text: string, keyboard?: InlineKeyboard): Promise<void> {
    try {
      await bot.api.sendMessage(e.link.chatId, text, { reply_markup: keyboard });
    } catch (err) {
      // blocked the bot: no more messages until they switch them on again
      if (isChatGone(err)) await this.links.update(e.user.id, { notify: false });
      this.logger.warn(`Message to ${e.user.login} not sent: ${telegramErrorText(err)}`);
    }
  }
}
