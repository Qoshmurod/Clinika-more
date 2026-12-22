import { Gender } from '../../../common/constants/enums';

/** N normal, L / H outside the range, LL / HH beyond the critical limits, A abnormal text answer. */
export type ResultFlag = 'N' | 'L' | 'H' | 'LL' | 'HH' | 'A';

export interface RangeRule {
  gender: Gender | null;
  ageFromMonths: number | null;
  ageToMonths: number | null;
  low: number | null;
  high: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  normalText: string | null;
}

/** Whole months between birth and the day of the result; null when the birth date is unknown. */
export const ageInMonths = (birthDate: string | null, on: Date): number | null => {
  if (!birthDate) return null;
  const [y, m, d] = birthDate.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  let months = (on.getUTCFullYear() - y) * 12 + (on.getUTCMonth() + 1 - m);
  if (on.getUTCDate() < d) months -= 1;
  return Math.max(0, months);
};

const matches = (r: RangeRule, gender: Gender | null, age: number | null): boolean => {
  if (r.gender && r.gender !== gender) return false;
  if (r.ageFromMonths != null && (age == null || age < r.ageFromMonths)) return false;
  if (r.ageToMonths != null && (age == null || age >= r.ageToMonths)) return false;
  return true;
};

const span = (r: RangeRule): number => (r.ageToMonths ?? 12 * 150) - (r.ageFromMonths ?? 0);

/**
 * The range that applies to a patient: a sex-specific one beats a general one, then the narrower age band wins.
 * A range limited by age never applies when the age is unknown.
 */
export const pickRange = <T extends RangeRule>(ranges: T[], gender: Gender | null, ageMonths: number | null): T | null => {
  const candidates = ranges.filter((r) => matches(r, gender, ageMonths));
  if (!candidates.length) return null;
  return [...candidates].sort((a, b) => Number(!!b.gender) - Number(!!a.gender) || span(a) - span(b))[0];
};

const norm = (s: string): string => s.trim().toLocaleLowerCase('uz');

/** Flag of a numeric value against a range (null: no range or nothing to compare with). */
export const flagNumber = (value: number, range: Pick<RangeRule, 'low' | 'high' | 'criticalLow' | 'criticalHigh'> | null): ResultFlag | null => {
  if (!range) return null;
  const { low, high, criticalLow, criticalHigh } = range;
  if (low == null && high == null && criticalLow == null && criticalHigh == null) return null;
  if (criticalLow != null && value < criticalLow) return 'LL';
  if (criticalHigh != null && value > criticalHigh) return 'HH';
  if (low != null && value < low) return 'L';
  if (high != null && value > high) return 'H';
  return 'N';
};

/** Flag of a text / option answer: anything but the normal answer is abnormal. */
export const flagText = (value: string, range: Pick<RangeRule, 'normalText'> | null): ResultFlag | null => {
  if (!range?.normalText) return null;
  return norm(value) === norm(range.normalText) ? 'N' : 'A';
};

export const isOutOfRange = (flag: ResultFlag | null): boolean => !!flag && flag !== 'N';

/** "3.5 – 5.0", "< 5", "> 1.2", "Manfiy" — the reference column of the printed result. */
export const formatReference = (low: number | null, high: number | null, text: string | null, decimals = 2): string => {
  const f = (n: number) => Number(n.toFixed(decimals)).toString();
  if (text) return text;
  if (low != null && high != null) return `${f(low)} – ${f(high)}`;
  if (high != null) return `≤ ${f(high)}`;
  if (low != null) return `≥ ${f(low)}`;
  return '';
};

/** Parses what the laborant typed: "12,5" and "12.5" are the same number. */
export const parseNumber = (raw: string): number | null => {
  const s = raw.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^[-+]?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
