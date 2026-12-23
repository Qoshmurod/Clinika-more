import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { runAsSystem } from '../../common/branch-scope/branch-scope';
import { AppointmentsService } from './appointments.service';

const FIRST_RUN_MS = 60_000;
const EVERY_MS = 60 * 60_000;

/** Closes bookings of earlier days that nobody came for: shortly after start, then hourly. */
@Injectable()
export class AppointmentsWatchService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AppointmentsWatchService.name);
  private readonly timers: NodeJS.Timeout[] = [];

  constructor(private readonly appointments: AppointmentsService) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.timers.push(setTimeout(() => void this.tick(), FIRST_RUN_MS).unref(), setInterval(() => void this.tick(), EVERY_MS).unref());
  }

  onModuleDestroy(): void {
    for (const t of this.timers) clearTimeout(t);
  }

  private async tick(): Promise<void> {
    try {
      const n = await runAsSystem(() => this.appointments.closeMissed());
      if (n) this.logger.log(`Marked ${n} missed appointment(s)`);
    } catch (err) {
      this.logger.warn(`Closing missed appointments failed: ${(err as Error).message}`);
    }
  }
}
