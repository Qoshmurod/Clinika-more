import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { BranchDirectory } from '../branches/branch-directory.service';
import { EquipmentService } from './equipment.service';

const EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_RUN_MS = 2 * 60 * 1000;

/** Checks equipment verification / service dates a little after start and then every 6 hours (admin Telegram). */
@Injectable()
export class EquipmentWatchService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Equipment');
  private timers: NodeJS.Timeout[] = [];
  private running = false;

  constructor(
    private readonly equipment: EquipmentService,
    private readonly branches: BranchDirectory,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    const first = setTimeout(() => void this.run(), FIRST_RUN_MS);
    const every = setInterval(() => void this.run(), EVERY_MS);
    first.unref();
    every.unref();
    this.timers = [first, every];
  }

  onModuleDestroy(): void {
    for (const t of this.timers) clearTimeout(t);
  }

  async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const sent = (await this.branches.forEachActive(() => this.equipment.checkDueDates())).reduce((a, b) => a + b, 0);
      if (sent) this.logger.log(`Sent ${sent} equipment due-date alert(s)`);
    } catch (e) {
      this.logger.error(`Equipment check failed: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}
