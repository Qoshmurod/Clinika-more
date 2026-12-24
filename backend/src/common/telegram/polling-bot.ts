import { Logger } from '@nestjs/common';
import { Bot, GrammyError } from 'grammy';

const RESTART_DELAY_MS = 30_000;
const BOT_TOKEN_FORMAT = /^\d+:[\w-]{30,}$/;

export interface PollingBotStatus {
  /** A usable token is configured. */
  enabled: boolean;
  /** Connected to Telegram (getMe succeeded); `username` is known. */
  running: boolean;
  username: string | null;
}

export const telegramErrorText = (err: unknown): string => (err instanceof GrammyError ? `${err.error_code} ${err.description}` : err instanceof Error ? err.message : String(err));

/** The user blocked the bot or deleted the chat: nothing can be sent there until they press Start again. */
export const isChatGone = (err: unknown): boolean => err instanceof GrammyError && err.error_code === 403;

/**
 * One Telegram bot on long polling (no public URL needed). Without a token it stays off, and a wrong token or a lost
 * connection never fails the application: the error is logged and the connection is tried again.
 */
export class PollingBot {
  private bot: Bot | null = null;
  private username: string | null = null;
  private stopping = false;

  /** `variable` is the .env name of the token, `title` how the log calls the bot. */
  constructor(
    private readonly logger: Logger,
    private readonly variable: string,
    private readonly title: string,
  ) {}

  /** The bot to register handlers on, or null when it stays off. */
  create(token: string): Bot | null {
    if (!token) {
      this.logger.log(`${this.variable} is not set — the ${this.title} is off`);
      return null;
    }
    if (!BOT_TOKEN_FORMAT.test(token)) {
      this.logger.error(`${this.variable} does not look like a @BotFather token (123456789:AA…) — the ${this.title} is off`);
      return null;
    }
    const bot = new Bot(token);
    bot.catch((err) => this.logger.error(`Update ${err.ctx.update.update_id} failed: ${telegramErrorText(err.error)}`));
    this.bot = bot;
    return bot;
  }

  /** Starts polling in the background, once the handlers are registered. */
  start(): void {
    if (!this.bot) return;
    this.logger.log(`The ${this.title}: connecting to Telegram…`);
    void this.run(this.bot);
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.bot?.isRunning()) await this.bot.stop().catch(() => undefined);
  }

  get api(): Bot | null {
    return this.bot;
  }

  status(): PollingBotStatus {
    return { enabled: !!this.bot, running: !!this.username, username: this.username };
  }

  /** Polls until the app stops; restarts after a conflict (another process with the same token) or a lost connection. */
  private async run(bot: Bot): Promise<void> {
    while (!this.stopping) {
      try {
        await bot.start({
          allowed_updates: ['message', 'callback_query'],
          onStart: (me) => {
            this.username = me.username;
            this.logger.log(`The ${this.title} @${me.username} is running`);
          },
        });
        return;
      } catch (err) {
        if (err instanceof GrammyError && err.error_code === 401) {
          this.logger.error(`Telegram rejected ${this.variable} (401) — the ${this.title} is off until the token is fixed`);
          this.username = null;
          return;
        }
        this.logger.warn(`Bot polling stopped (${telegramErrorText(err)}); retrying in ${RESTART_DELAY_MS / 1000} s`);
        await new Promise((resolve) => setTimeout(resolve, RESTART_DELAY_MS).unref());
      }
    }
  }
}
