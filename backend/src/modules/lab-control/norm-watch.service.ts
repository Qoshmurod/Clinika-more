import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ReagentControlService } from './reagent-control.service';

const FIRST_RUN_MS = 90_000;
const EVERY_MS = 60 * 60_000;

/** Deducts the reagent norms of finished days: shortly after start, then hourly (idempotent per day and reagent). */
@Injectable()
export class NormWatchService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(NormWatchService.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly control: ReagentControlService) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.timers.push(setTimeout(() => void this.tick(), FIRST_RUN_MS).unref());
    this.timers.push(setInterval(() => void this.tick(), EVERY_MS).unref());
  }

  onModuleDestroy(): void {
    for (const t of this.timers) clearTimeout(t);
  }

  private async tick(): Promise<void> {
    try {
      const r = await this.control.runDeduction();
      if (r.days) this.logger.log(`Reagent norms deducted: ${r.days} day(s), ${r.movements} movement(s), ${r.shortfalls} shortfall(s)`);
    } catch (err) {
      this.logger.warn(`Reagent norm deduction failed: ${(err as Error).message}`);
    }
  }
}
