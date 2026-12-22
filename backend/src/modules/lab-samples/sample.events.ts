import { Injectable, Logger } from '@nestjs/common';
import { Subject, Subscription } from 'rxjs';

/** A sample was rejected: the Telegram bot asks the patient to give a new one (emitted after the commit). */
export interface RejectedSampleEvent {
  sampleId: string;
  patientId: string;
  sampleType: string;
  reason: string;
}

@Injectable()
export class SampleEvents {
  private readonly logger = new Logger(SampleEvents.name);
  private readonly rejected = new Subject<RejectedSampleEvent>();

  emitRejected(event: RejectedSampleEvent): void {
    this.rejected.next(event);
  }

  onRejected(handler: (event: RejectedSampleEvent) => Promise<void>): Subscription {
    return this.rejected.subscribe((e) => {
      handler(e).catch((err: unknown) => this.logger.error(`Sample listener failed: ${err instanceof Error ? err.message : String(err)}`));
    });
  }
}
