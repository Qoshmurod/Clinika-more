/**
 * Month-over-month comparison windows.
 * A finished month is compared with the whole previous month. The month in progress is compared day for day:
 * 1..today against 1..the same day of the previous month (capped at its last day), so a half month is not
 * measured against a full one.
 */

export interface DayWindow {
  dateFrom: string; // YYYY-MM-DD, inclusive
  dateTo: string; // YYYY-MM-DD, inclusive
}

export interface MonthWindows {
  month: string; // YYYY-MM
  previousMonth: string; // YYYY-MM
  current: DayWindow;
  previous: DayWindow;
  /** True when `month` is still in progress and both windows stop at the same day number. */
  partial: boolean;
}

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const pad = (n: number): string => String(n).padStart(2, '0');

export const lastDayOfMonth = (month: string): number => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

export const previousMonthOf = (month: string): string => {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
};

/**
 * @param month YYYY-MM, or undefined for the month of `today`
 * @param today YYYY-MM-DD in the clinic's timezone
 * @returns the windows, or 'FUTURE' when `month` has not started yet
 */
export const monthWindows = (month: string | undefined, today: string): MonthWindows | 'FUTURE' => {
  const thisMonth = today.slice(0, 7);
  const target = month ?? thisMonth;
  if (target > thisMonth) return 'FUTURE';
  const prev = previousMonthOf(target);
  if (target === thisMonth) {
    const day = Number(today.slice(8, 10));
    const prevDay = Math.min(day, lastDayOfMonth(prev));
    return {
      month: target,
      previousMonth: prev,
      current: { dateFrom: `${target}-01`, dateTo: today },
      previous: { dateFrom: `${prev}-01`, dateTo: `${prev}-${pad(prevDay)}` },
      partial: day < lastDayOfMonth(target),
    };
  }
  return {
    month: target,
    previousMonth: prev,
    current: { dateFrom: `${target}-01`, dateTo: `${target}-${pad(lastDayOfMonth(target))}` },
    previous: { dateFrom: `${prev}-01`, dateTo: `${prev}-${pad(lastDayOfMonth(prev))}` },
    partial: false,
  };
};

/** Change in percent with one decimal; null when there is nothing to compare with (previous is 0). */
export const changePercent = (current: number, previous: number): number | null => {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
};
