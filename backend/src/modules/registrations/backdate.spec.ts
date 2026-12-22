import { BadRequestException } from '@nestjs/common';
import { BACKDATE_MAX_DAYS, backdatedInstant, resolveBackdate } from './backdate';

describe('resolveBackdate', () => {
  it('treats missing and today as a normal checkout', () => {
    expect(resolveBackdate(undefined, '2026-12-18')).toBeNull();
    expect(resolveBackdate(null, '2026-12-18')).toBeNull();
    expect(resolveBackdate('2026-12-18', '2026-12-18')).toBeNull();
  });

  it('accepts an earlier day inside the window', () => {
    expect(resolveBackdate('2026-12-17', '2026-12-18')).toBe('2026-12-17');
    expect(resolveBackdate('2026-11-17', '2026-12-18')).toBe('2026-11-17');
  });

  it('rejects future, malformed and too old days', () => {
    expect(() => resolveBackdate('2026-12-19', '2026-12-18')).toThrow(BadRequestException);
    expect(() => resolveBackdate('2026-02-30', '2026-12-18')).toThrow(BadRequestException);
    expect(() => resolveBackdate('18.12.2026', '2026-12-18')).toThrow(BadRequestException);
    expect(BACKDATE_MAX_DAYS).toBe(31);
    expect(() => resolveBackdate('2026-11-16', '2026-12-18')).toThrow(BadRequestException);
  });
});

describe('backdatedInstant', () => {
  it('keeps the local time of day on the earlier day', () => {
    const now = new Date('2026-12-18T05:30:15.000Z'); // 10:30:15 in Tashkent (UTC+5)
    expect(backdatedInstant('2026-12-17', 'Asia/Tashkent', now).toISOString()).toBe('2026-12-17T05:30:15.000Z');
  });
});
