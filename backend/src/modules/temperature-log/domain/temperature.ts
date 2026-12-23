/** One reading the laboratory expects per working day, e.g. { name: 'Ertalab', until: '10:00' }. */
export interface TemperatureShift {
  name: string;
  /** Local time after which a missing reading counts as missed. */
  until: string;
}

export interface TemperatureSchedule {
  /** First day it applies to, YYYY-MM-DD. */
  validFrom: string;
  low: number | null;
  high: number | null;
  shifts: TemperatureShift[];
  /** ISO weekdays, 1 = Monday. */
  weekdays: number[];
}

export type SlotState = 'OK' | 'OUT' | 'NOT_MEASURED' | 'WAITING' | 'MISSED';

export const isOutOfLimits = (value: number, { low, high }: Pick<TemperatureSchedule, 'low' | 'high'>): boolean => (low != null && value < low) || (high != null && value > high);

/** The schedule in force on a day: the newest one that has already started. */
export const scheduleOn = <T extends TemperatureSchedule>(schedules: T[], day: string): T | null =>
  schedules.reduce<T | null>((best, s) => (s.validFrom <= day && (!best || s.validFrom > best.validFrom) ? s : best), null);

export const isoWeekday = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay() || 7;

export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string): string[] => {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return days;
};

/** Is a reading expected on this day at all. */
export const isExpected = (schedule: TemperatureSchedule | null, day: string, closedOn: string | null): schedule is TemperatureSchedule =>
  !!schedule && schedule.weekdays.includes(isoWeekday(day)) && (!closedOn || day < closedOn);

/** `now` is the clinic's local day and time. */
export const slotState = (reading: { value: number | null; isOut: boolean } | null, day: string, until: string, now: { day: string; time: string }): SlotState => {
  if (reading) {
    if (reading.value == null) return 'NOT_MEASURED';
    return reading.isOut ? 'OUT' : 'OK';
  }
  return day > now.day || (day === now.day && now.time <= until) ? 'WAITING' : 'MISSED';
};

/**
 * A changed schedule never rewrites days that already have readings: it starts after the last of them, today at the
 * earliest.
 */
export const nextValidFrom = (today: string, lastReadingDay: string | null): string => (lastReadingDay && lastReadingDay >= today ? addDays(lastReadingDay, 1) : today);

/** "2 – 8", "≤ −18" */
export const limitsText = ({ low, high }: Pick<TemperatureSchedule, 'low' | 'high'>): string => {
  if (low != null && high != null) return `${low} … ${high} °C`;
  return low != null ? `≥ ${low} °C` : `≤ ${high} °C`;
};
