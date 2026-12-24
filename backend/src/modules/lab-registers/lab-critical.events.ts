import { Injectable, Logger } from '@nestjs/common';
import { Subject, Subscription } from 'rxjs';

export interface RaisedCritical {
  branchId: string;
  /** Doctor of the visit, when the sample came from one. */
  doctorId: string | null;
  /** Ticket number, or the patient code without a visit. Never a name, test or value: the listeners send it outside. */
  reference: string;
}

/** In-process notifications, emitted after the commit. A failing listener never reaches the HTTP request. */
@Injectable()
export class LabCriticalEvents {
  private readonly logger = new Logger(LabCriticalEvents.name);
  private readonly raised = new Subject<RaisedCritical>();

  emitRaised(alert: RaisedCritical): void {
    this.raised.next(alert);
  }

  onRaised(handler: (alert: RaisedCritical) => Promise<void>): Subscription {
    return this.raised.subscribe((a) => {
      handler(a).catch((err: unknown) => this.logger.error(`Critical result listener failed: ${err instanceof Error ? err.message : String(err)}`));
    });
  }
}
