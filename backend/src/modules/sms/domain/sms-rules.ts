import { canonicalPhone } from '../../../common/utils/phone.util';
import { timeInTz } from '../../../common/utils/time.util';

/** Patients are not woken up: messages go out between these hours of the clinic's day. */
export const SEND_FROM_HOUR = 8;
export const SEND_TO_HOUR = 21;
export const MAX_ATTEMPTS = 5;

export const mayText = (now: Date, timezone: string): boolean => {
  const hour = Number(timeInTz(timezone, now).slice(0, 2));
  return hour >= SEND_FROM_HOUR && hour < SEND_TO_HOUR;
};

/** 998XXXXXXXXX, or null for a number the gateway cannot reach. */
export const smsPhone = (raw: string | null | undefined): string | null => {
  const phone = canonicalPhone(raw);
  return /^998\d{9}$/.test(phone) ? phone : null;
};

/** One typographic apostrophe turns the whole message into Unicode: 70 characters per part instead of 160. */
export const smsText = (template: string, values: Record<string, string>): string =>
  template
    .replace(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all)
    .replace(/[‘’ʻʼ`´]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);

/** A booking moved to another time gets a new reminder; the old one no longer matches. */
export const reminderKey = (appointmentId: string, startsAt: Date): string => `appointment:${appointmentId}:${startsAt.getTime()}`;

/** 1, 2, 4, 8 minutes. */
export const retryAt = (now: Date, attempts: number): Date => new Date(now.getTime() + 60_000 * 2 ** (attempts - 1));

/** Gateway states of a message. Anything unknown means "still on its way". */
export const deliveryOf = (status: string): 'DELIVERED' | 'FAILED' | null => {
  const s = status.toUpperCase();
  if (s === 'DELIVERED' || s === 'DELIVRD') return 'DELIVERED';
  if (['REJECTED', 'REJECTD', 'EXPIRED', 'UNDELIV', 'UNDELIVERABLE', 'DELETED'].includes(s)) return 'FAILED';
  return null;
};
