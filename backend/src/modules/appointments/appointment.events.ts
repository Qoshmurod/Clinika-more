import { Injectable, Logger } from '@nestjs/common';
import { Subject, Subscription } from 'rxjs';

/** What the clinic did with a booking after it was made; the patient is told about it. */
export interface AppointmentChange {
  id: string;
  kind: 'BOOKED' | 'MOVED' | 'CANCELLED';
}

/** In-process notifications, emitted after the commit. A failing listener never reaches the HTTP request. */
@Injectable()
export class AppointmentEvents {
  private readonly logger = new Logger(AppointmentEvents.name);
  private readonly changes = new Subject<AppointmentChange>();

  emit(change: AppointmentChange): void {
    this.changes.next(change);
  }

  onChange(handler: (change: AppointmentChange) => Promise<void>): Subscription {
    return this.changes.subscribe((c) => {
      handler(c).catch((err: unknown) => this.logger.error(`Appointment listener failed: ${err instanceof Error ? err.message : String(err)}`));
    });
  }
}
