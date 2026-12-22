export interface RateLimit {
  windowMs: number;
  max: number;
}

/**
 * In-memory sliding-window limiter keyed by Telegram user (one backend process runs the bot). A hit is allowed only
 * when it fits every window; denied hits are not counted.
 */
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly longest: number;

  constructor(private readonly limits: RateLimit[]) {
    this.longest = Math.max(...limits.map((l) => l.windowMs));
  }

  hit(key: string, now: number = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.longest);
    const allowed = this.limits.every((l) => recent.filter((t) => now - t < l.windowMs).length < l.max);
    if (allowed) recent.push(now);
    if (recent.length) this.hits.set(key, recent);
    else this.hits.delete(key);
    return allowed;
  }

  /** Drops keys whose every hit is older than the longest window (called periodically). */
  sweep(now: number = Date.now()): void {
    for (const [key, times] of this.hits) if (times.every((t) => now - t >= this.longest)) this.hits.delete(key);
  }
}
