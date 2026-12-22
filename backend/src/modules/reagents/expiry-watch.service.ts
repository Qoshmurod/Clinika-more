import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { BranchDirectory } from '../branches/branch-directory.service';
import { ReagentsService } from './reagents.service';

const FIRST_RUN_MS = 120_000;
const EVERY_MS = 60 * 60_000;

/** Reports batches that expire within 30 days or expired: shortly after start, then hourly (once per batch and level). */
@Injectable()
export class ExpiryWatchService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ExpiryWatchService.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(
    private readonly reagents: ReagentsService,
    private readonly branches: BranchDirectory,
  ) {}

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
      const n = (await this.branches.forEachActive(() => this.reagents.notifyExpiring())).reduce((a, b) => a + b, 0);
      if (n) this.logger.log(`Expiry alert: ${n} batch(es)`);
    } catch (err) {
      this.logger.warn(`Expiry check failed: ${(err as Error).message}`);
    }
  }
}
