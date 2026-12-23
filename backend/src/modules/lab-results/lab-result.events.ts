import { Injectable, Logger } from '@nestjs/common';
import { Subject, Subscription } from 'rxjs';
import type { BotLang } from '../telegram-bot/entities/telegram-chat.entity';

/** What is needed to take a deleted result back from the chats it was sent to. */
export interface RetractedResult {
  title: string;
  deliveries: { chatId: number; language: BotLang | null; messageIds: number[] }[];
}

/**
 * In-process notifications from the lab results module (emitted after the transaction committed). The Telegram bot
 * listens; a failing listener is logged and never reaches the HTTP request that caused the event.
 */
@Injectable()
export class LabResultEvents {
  private readonly logger = new Logger(LabResultEvents.name);
  private readonly created = new Subject<string>();
  private readonly deleted = new Subject<RetractedResult>();

  /** A patient may see the result now: it was released, or its visit was paid. The same result may come again. */
  emitCreated(resultId: string): void {
    this.created.next(resultId);
  }

  emitDeleted(result: RetractedResult): void {
    if (result.deliveries.length) this.deleted.next(result);
  }

  onCreated(handler: (resultId: string) => Promise<void>): Subscription {
    return this.created.subscribe((id) => this.run(() => handler(id)));
  }

  onDeleted(handler: (result: RetractedResult) => Promise<void>): Subscription {
    return this.deleted.subscribe((r) => this.run(() => handler(r)));
  }

  private run(task: () => Promise<void>): void {
    task().catch((err: unknown) => this.logger.error(`Lab result listener failed: ${err instanceof Error ? err.message : String(err)}`));
  }
}
