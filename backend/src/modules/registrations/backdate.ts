import { BadRequestException } from '@nestjs/common';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

/** How far back a forgotten payment may be entered (days before today, clinic time zone). */
export const BACKDATE_MAX_DAYS = 31;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const dayNumber = (day: string): number => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / 86_400_000;
const isRealDay = (day: string): boolean =>
  DAY_RE.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day;

/**
 * The earlier clinic day a checkout is booked on, or null for a normal (today) checkout.
 * Throws for a malformed day, a future day, or a day older than BACKDATE_MAX_DAYS.
 */
export const resolveBackdate = (paymentDate: string | null | undefined, today: string): string | null => {
  if (!paymentDate || paymentDate === today) return null;
  if (!isRealDay(paymentDate)) throw new BadRequestException(`Invalid paymentDate ${paymentDate} (YYYY-MM-DD)`);
  if (paymentDate > today) throw new BadRequestException('A payment cannot be entered for a future day');
  if (dayNumber(today) - dayNumber(paymentDate) > BACKDATE_MAX_DAYS) {
    throw new BadRequestException(`A payment can be entered at most ${BACKDATE_MAX_DAYS} days back`);
  }
  return paymentDate;
};

/** The current local time of day placed on an earlier clinic day, as a UTC instant (keeps the day's order natural). */
export const backdatedInstant = (day: string, tz: string, now: Date = new Date()): Date =>
  fromZonedTime(`${day}T${formatInTimeZone(now, tz, 'HH:mm:ss.SSS')}`, tz);
