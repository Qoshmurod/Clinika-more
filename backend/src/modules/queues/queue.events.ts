import { Injectable, Logger } from '@nestjs/common';
import { Subject, Subscription } from 'rxjs';

export interface CalledTicket {
  patientId: string;
  ticketNumber: string;
  roomNumber: string | null;
}

/** In-process notifications, emitted after the commit. A failing listener never reaches the HTTP request. */
@Injectable()
export class QueueEvents {
  private readonly logger = new Logger(QueueEvents.name);
  private readonly called = new Subject<CalledTicket>();

  emitCalled(ticket: CalledTicket): void {
    this.called.next(ticket);
  }

  onCalled(handler: (ticket: CalledTicket) => Promise<void>): Subscription {
    return this.called.subscribe((t) => {
      handler(t).catch((err: unknown) => this.logger.error(`Queue listener failed: ${err instanceof Error ? err.message : String(err)}`));
    });
  }
}
