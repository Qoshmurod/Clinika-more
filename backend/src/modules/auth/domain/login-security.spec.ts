import { codeHash, lockedUntil, LOCKOUT, minutesLeft, newCode, parseCode, sameHash } from './login-security';

const at = (iso: string) => new Date(iso);

describe('lockedUntil', () => {
  const now = at('2026-12-18T10:00:00Z');

  it('is open below the limit', () => {
    expect(lockedUntil([at('2026-12-18T09:59:00Z')], LOCKOUT.MAX_PER_IP, 15, now)).toBeNull();
  });

  it('locks until the oldest counted failure leaves the window', () => {
    const fails = ['09:59', '09:58', '09:57', '09:56', '09:55'].map((t) => at(`2026-12-18T${t}:00Z`));
    expect(lockedUntil(fails, 5, 15, now)).toEqual(at('2026-12-18T10:10:00Z'));
  });

  it('is open again once the window has passed', () => {
    const fails = ['09:50', '09:49', '09:48', '09:47', '09:45'].map((t) => at(`2026-12-18T${t}:00Z`));
    expect(lockedUntil(fails, 5, 15, now)).toBeNull();
  });
});

describe('minutesLeft', () => {
  it('rounds up and is at least 1', () => {
    const now = at('2026-12-18T10:00:00Z');
    expect(minutesLeft(at('2026-12-18T10:09:01Z'), now)).toBe(10);
    expect(minutesLeft(at('2026-12-18T10:00:00Z'), now)).toBe(1);
  });
});

describe('two-factor code', () => {
  it('is always 6 digits', () => {
    for (let i = 0; i < 200; i++) expect(newCode()).toMatch(/^\d{6}$/);
  });

  it('accepts spaces and dashes only', () => {
    expect(parseCode(' 123 456 ')).toBe('123456');
    expect(parseCode('123-456')).toBe('123456');
    expect(parseCode('12345')).toBeNull();
    expect(parseCode('12345a')).toBeNull();
    expect(parseCode(123456)).toBeNull();
  });

  it('hashes per challenge and compares safely', () => {
    const h = codeHash('c1', '123456');
    expect(h).not.toBe(codeHash('c2', '123456'));
    expect(sameHash(h, codeHash('c1', '123456'))).toBe(true);
    expect(sameHash(h, codeHash('c1', '654321'))).toBe(false);
    expect(sameHash(h, '')).toBe(false);
  });
});
