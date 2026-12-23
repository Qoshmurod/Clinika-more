export interface ParticipantResult {
  attended: boolean;
  correct: number | null;
  total: number | null;
  passed: boolean | null;
}

/**
 * Passed, failed, or null while the result is not entered. With a pass mark in the program the score decides;
 * without one the trainer decides, because the application knows no official pass mark.
 */
export const outcome = (r: ParticipantResult, passPercent: number | null): boolean | null => {
  if (!r.attended) return false;
  if (passPercent === null) return r.passed;
  if (r.correct === null || r.total === null) return null;
  return r.correct * 100 >= passPercent * r.total;
};

/** The same day `months` later, or the last day of a shorter month: 31.08 + 6 months = 28.02 (29.02). */
export const addMonths = (day: string, months: number): string => {
  const [y, m, d] = day.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay))).toISOString().slice(0, 10);
};
