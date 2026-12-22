/** Equipment due dates: metrological verification and service, with "soon" / "overdue" levels for alerts. */
export type DueLevel = 0 | 1 | 2;

/** YYYY-MM-DD + whole months (end-of-month safe: 31 Jan + 1 month = 28/29 Feb). */
export const addMonths = (day: string, months: number): string => {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
};

export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** 0 fine (or no date), 1 due within `soonDays`, 2 overdue (the date has passed). */
export const dueLevel = (dueOn: string | null, today: string, soonDays: number): DueLevel => {
  if (!dueOn) return 0;
  if (dueOn < today) return 2;
  return daysBetween(today, dueOn) <= soonDays ? 1 : 0;
};

/** Next date after an event: an explicit "valid until" wins, else done + interval; no interval → null. */
export const nextDue = (doneOn: string, intervalMonths: number | null, validUntil?: string | null): string | null =>
  validUntil ? validUntil.slice(0, 10) : intervalMonths ? addMonths(doneOn, intervalMonths) : null;

/** An alert goes out when the level rises; a fall (after a new verification) only lowers the stored level. */
export const alertNeeded = (current: DueLevel, alerted: number): boolean => current > alerted;
