import { createHash, randomInt, timingSafeEqual } from 'crypto';

/**
 * Pure rules of login protection (no I/O, unit tested).
 *
 * Lockout: failed attempts are read back from login_history, so nothing new is stored for it.
 *  - 5 failures for one login from one IP within 15 minutes lock that login for that IP (the clinic shares one IP,
 *    so other staff keep working);
 *  - 20 failures for one login from any IPs within 15 minutes lock that login everywhere (a spread-out attack).
 * A successful login resets both counters. A locked attempt is not counted, so waiting is enough to get back in.
 */
export const LOCKOUT = {
  WINDOW_MINUTES: 15,
  MAX_PER_IP: 5,
  MAX_PER_LOGIN: 20,
} as const;

/** Failure reasons that count toward a lockout (a blocked or inactive account does not). */
export const COUNTED_FAILURES = ['USER_NOT_FOUND', 'INVALID_PASSWORD', 'INVALID_2FA_CODE'] as const;

/**
 * When the lock ends, or null when there is none.
 * `failures` are the newest counted failures inside the window, newest first (at most `max` of them are needed).
 */
export function lockedUntil(failures: Date[], max: number, windowMinutes: number = LOCKOUT.WINDOW_MINUTES, now: Date = new Date()): Date | null {
  if (failures.length < max) return null;
  const until = new Date(failures[max - 1].getTime() + windowMinutes * 60_000);
  return until > now ? until : null;
}

/** Whole minutes left until `until`, at least 1. */
export const minutesLeft = (until: Date, now: Date = new Date()): number => Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 60_000));

/**
 * Codes of an authenticator app are guessable in the long run (6 digits), and the short lock lets a patient attacker who
 * knows the password go on for weeks. So 20 wrong codes within a day also stop app codes for the rest of that day;
 * a recovery code still opens the account, and a reset or a new password clears the count.
 */
export const APP_CODE_LOCK = { WINDOW_MINUTES: 24 * 60, MAX: 20, REASONS: ['INVALID_2FA_CODE'] } as const;

/** Second step of the login; the digits also fit authenticator apps. */
export const TWO_FACTOR = {
  DIGITS: 6,
  TTL_SECONDS: 300,
  MAX_ATTEMPTS: 5,
} as const;

export const newCode = (): string => String(randomInt(0, 10 ** TWO_FACTOR.DIGITS)).padStart(TWO_FACTOR.DIGITS, '0');

/** Stored instead of the code; salted with the challenge id so equal codes never share a hash. */
export const codeHash = (challengeId: string, code: string): string => createHash('sha256').update(`${challengeId}:${code}`).digest('hex');

/** "123 456", "123-456" → "123456"; anything that is not exactly 6 digits → null. */
export function parseCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const digits = input.replace(/[\s-]/g, '');
  return new RegExp(`^\\d{${TWO_FACTOR.DIGITS}}$`).test(digits) ? digits : null;
}

export function sameHash(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
}
