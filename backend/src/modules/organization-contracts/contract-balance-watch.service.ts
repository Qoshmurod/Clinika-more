import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { BranchDirectory } from '../branches/branch-directory.service';
import { OrganizationContractsService } from './organization-contracts.service';

const EVERY_MS = 5 * 60 * 1000;
const FIRST_RUN_MS = 90 * 1000;

/** Checks organization contract balances a little after start and then every 5 minutes (admin Telegram alerts). */
@Injectable()
export class ContractBalanceWatchService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('ContractBalance');
  private timers: NodeJS.Timeout[] = [];
  private running = false;

  constructor(
    private readonly contracts: OrganizationContractsService,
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
      const sent = (await this.branches.forEachActive(() => this.contracts.checkBalances())).reduce((a, b) => a + b, 0);
      if (sent) this.logger.log(`Sent ${sent} contract balance alert(s)`);
    } catch (e) {
      this.logger.error(`Balance check failed: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}
