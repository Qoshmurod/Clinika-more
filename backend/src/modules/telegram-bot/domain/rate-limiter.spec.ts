import { SlidingWindowLimiter } from './rate-limiter';

const MIN = 60_000;

describe('SlidingWindowLimiter', () => {
  it('allows up to max per window, then frees up as hits age out', () => {
    const limiter = new SlidingWindowLimiter([{ windowMs: 10 * MIN, max: 2 }]);
    expect(limiter.hit('a', 0)).toBe(true);
    expect(limiter.hit('a', 1 * MIN)).toBe(true);
    expect(limiter.hit('a', 2 * MIN)).toBe(false);
    expect(limiter.hit('a', 10 * MIN)).toBe(true);
  });

  it('a hit must fit every window; denied hits are not counted', () => {
    const limiter = new SlidingWindowLimiter([
      { windowMs: 10 * MIN, max: 2 },
      { windowMs: 60 * MIN, max: 3 },
    ]);
    expect(limiter.hit('a', 0)).toBe(true);
    expect(limiter.hit('a', MIN)).toBe(true);
    expect(limiter.hit('a', 2 * MIN)).toBe(false);
    expect(limiter.hit('a', 11 * MIN)).toBe(true);
    expect(limiter.hit('a', 22 * MIN)).toBe(false); // hourly window is full (0, 1, 11)
    expect(limiter.hit('a', 61 * MIN)).toBe(true);
  });

  it('keys are independent', () => {
    const limiter = new SlidingWindowLimiter([{ windowMs: MIN, max: 1 }]);
    expect(limiter.hit('a', 0)).toBe(true);
    expect(limiter.hit('b', 0)).toBe(true);
    expect(limiter.hit('a', 1)).toBe(false);
  });

  it('sweep forgets idle keys only', () => {
    const limiter = new SlidingWindowLimiter([{ windowMs: MIN, max: 1 }]);
    limiter.hit('a', 0);
    limiter.sweep(MIN - 1);
    expect(limiter.hit('a', MIN - 1)).toBe(false);
    limiter.sweep(MIN);
    expect(limiter.hit('a', MIN)).toBe(true);
  });
});
