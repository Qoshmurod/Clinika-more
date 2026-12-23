import type { RangeRule, ResultFlag } from '../../lab-reports/domain/reference-range';

/** One value beyond the critical limit the laboratory set, with that limit as it was at the time. */
export interface CriticalItem {
  testId: string;
  name: string;
  value: number;
  unit: string | null;
  flag: 'LL' | 'HH';
  limit: number;
}

export const CRITICAL_STATES = ['OPEN', 'ACKNOWLEDGED', 'WITHDRAWN'] as const;
export type CriticalState = (typeof CRITICAL_STATES)[number];

export const criticalItem = (
  test: { id: string; name: string; unit: string | null },
  value: number | null,
  flag: ResultFlag | null,
  range: Pick<RangeRule, 'criticalLow' | 'criticalHigh'> | null,
): CriticalItem | null => {
  if (value == null || (flag !== 'LL' && flag !== 'HH')) return null;
  const limit = flag === 'LL' ? range?.criticalLow : range?.criticalHigh;
  return limit == null ? null : { testId: test.id, name: test.name, value, unit: test.unit, flag, limit };
};

/** Something the responsible people have not been told yet: a new critical value, or another number for a known one. */
export const hasNewCritical = (old: CriticalItem[], next: CriticalItem[]): boolean =>
  next.some((n) => !old.some((o) => o.testId === n.testId && o.value === n.value && o.flag === n.flag));

/** "X: 7 mmol/l (> 6)" */
export const criticalText = (i: CriticalItem): string => `${i.name}: ${i.value}${i.unit ? ` ${i.unit}` : ''} (${i.flag === 'LL' ? '<' : '>'} ${i.limit})`;

/** Only an acknowledgement recorded after the last change counts. */
export const criticalState = (a: { withdrawnAt: Date | null; changedAt: Date }, acknowledgedAt: Date[]): CriticalState => {
  if (a.withdrawnAt) return 'WITHDRAWN';
  return acknowledgedAt.some((at) => at >= a.changedAt) ? 'ACKNOWLEDGED' : 'OPEN';
};
