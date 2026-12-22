import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ArticlesService } from './articles.service';

const EVERY_MS = 10 * 60 * 1000;
const FIRST_RUN_MS = 60 * 1000;

/** Runs the website clean-up a minute after start and then every 10 minutes (expired articles, abandoned uploads). */
@Injectable()
export class WebsiteCleanupService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('WebsiteCleanup');
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly articles: ArticlesService) {}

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
    try {
      await this.articles.purgeExpired();
      await this.articles.purgeStaleUploads();
    } catch (e) {
      this.logger.error(`Clean-up failed: ${(e as Error).message}`);
    }
  }
}
