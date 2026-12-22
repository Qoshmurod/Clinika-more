import { parseNumber } from '../../lab-reports/domain/reference-range';

/** What a sample must meet. Limits are inclusive: "not less than" low, "not more than" high; text is the expected answer. */
export interface Requirement {
  low: number | null;
  high: number | null;
  text: string | null;
}

/** A measured number; "<" / ">" when the value lies beyond what the method can measure ("< 0.01", "> 300"). */
export interface Measured {
  sign: '<' | '>' | null;
  value: number;
}

/** "12,5", "<0.01", "> 300"; null when it is not a number. */
export const parseMeasured = (raw: string): Measured | null => {
  const s = raw.trim();
  const sign = s.startsWith('<') ? '<' : s.startsWith('>') ? '>' : null;
  const value = parseNumber(sign ? s.slice(1) : s);
  return value == null ? null : { sign, value };
};

export const formatMeasured = (m: Measured): string => (m.sign ? `${m.sign} ${m.value}` : String(m.value));

/** true / false, or null when there is no limit or a "<" / ">" value does not decide it. */
export const numberConforms = (m: Measured, { low, high }: Requirement): boolean | null => {
  if (low == null && high == null) return null;
  if (m.sign === '<') {
    if (low != null) return m.value <= low ? false : null;
    return m.value <= high! ? true : null;
  }
  if (m.sign === '>') {
    if (high != null) return m.value >= high ? false : null;
    return m.value >= low! ? true : null;
  }
  return (low == null || m.value >= low) && (high == null || m.value <= high);
};

const norm = (s: string): string => s.trim().toLocaleLowerCase('uz');

export const textConforms = (value: string, { text }: Requirement): boolean | null => (text ? norm(value) === norm(text) : null);

/** "6 – 9", "≤ 45", "≥ 1", "Aniqlanmasligi kerak"; "" without a requirement. */
export const formatRequirement = ({ low, high, text }: Requirement): string => {
  if (text) return text;
  if (low != null && high != null) return `${low} – ${high}`;
  if (high != null) return `≤ ${high}`;
  if (low != null) return `≥ ${low}`;
  return '';
};
