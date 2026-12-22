import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BranchDirectory } from '../../modules/branches/branch-directory.service';
import { AppConfig } from '../../config/configuration';

/**
 * Send-only Telegram messages to the super admin's chat (login codes, lockout alerts, contract and stock alerts).
 * Uses the Bot API sendMessage; no polling, so the same bot may also be used by other scripts.
 * Off when SECURITY_TELEGRAM_BOT_TOKEN or SECURITY_TELEGRAM_CHAT_ID is empty.
 */
@Injectable()
export class TelegramNotifier {
  private readonly logger = new Logger(TelegramNotifier.name);
  private readonly token: string;
  private readonly chatId: string;
  readonly twoFactorEnabled: boolean;

  constructor(
    config: ConfigService,
    private readonly branches: BranchDirectory,
  ) {
    const app = config.getOrThrow<AppConfig>('app');
    this.token = app.securityTelegram.botToken;
    this.chatId = app.securityTelegram.chatId;
    this.twoFactorEnabled = this.configured && app.securityTelegram.twoFactor;
  }

  get configured(): boolean {
    return !!this.token && !!this.chatId;
  }

  /** True when Telegram accepted the message. Never throws and never logs the token. */
  async send(text: string): Promise<boolean> {
    if (!this.configured) return false;
    try {
      const branch = await this.branches.currentName();
      const message = branch ? `${text}\nFilial: ${branch}` : text;
      const res = await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: this.chatId, text: message, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) this.logger.warn(`Telegram sendMessage failed: HTTP ${res.status}`);
      return res.ok;
    } catch (e) {
      this.logger.warn(`Telegram sendMessage failed: ${(e as Error).name}`);
      return false;
    }
  }
}
