export interface DeltaRule {
  deltaPercent: number | null;
  deltaAbsolute: number | null;
  deltaDays: number | null;
  deltaAnswer: boolean;
}

/** What to compare a new value with; `percent` / `absolute` are the largest differences allowed without a warning. */
export interface DeltaLimits {
  percent: number | null;
  absolute: number | null;
  answer: boolean;
}

const DAY_MS = 86_400_000;

/**
 * The limits that apply against one previous result, or null when a comparison would mislead: the laboratory set none,
 * the previous result is too old, or it was measured in another unit.
 */
export const deltaLimits = (rule: DeltaRule, previous: { date: Date; unit: string | null; isNumber: boolean }, unit: string | null, now: Date): DeltaLimits | null => {
  if (rule.deltaDays != null && now.getTime() - previous.date.getTime() > rule.deltaDays * DAY_MS) return null;
  if (!previous.isNumber) return rule.deltaAnswer ? { percent: null, absolute: null, answer: true } : null;
  if ((previous.unit ?? '') !== (unit ?? '')) return null;
  if (rule.deltaPercent == null && rule.deltaAbsolute == null) return null;
  return { percent: rule.deltaPercent, absolute: rule.deltaAbsolute, answer: false };
};
