export interface FindingItem {
  kind: 'TEST' | 'ORGANISM' | 'SITE_TEST';
  name: string;
  /** The answer, the quantity of a microorganism, or the measured value with its unit. */
  value: string | null;
}

export const FINDING_STATES = ['OPEN', 'NOTIFIED', 'NOT_REQUIRED', 'WITHDRAWN'] as const;
export type FindingState = (typeof FINDING_STATES)[number];

/** The same findings, in any order. jsonb does not keep the order of keys, so objects are compared by field. */
export const sameItems = (a: FindingItem[], b: FindingItem[]): boolean => {
  const keys = (items: FindingItem[]) => items.map((i) => JSON.stringify([i.kind, i.name, i.value])).sort();
  return JSON.stringify(keys(a)) === JSON.stringify(keys(b));
};

export const itemsText = (items: FindingItem[]): string => items.map((i) => (i.value ? `${i.name}: ${i.value}` : i.name)).join('; ');

/** A changed finding has to be reported again, so only notifications recorded after the change count. */
export const findingState = (f: { withdrawnAt: Date | null; notRequiredAt: Date | null; changedAt: Date }, notifiedRecordedAt: Date[]): FindingState => {
  if (f.withdrawnAt) return 'WITHDRAWN';
  if (f.notRequiredAt) return 'NOT_REQUIRED';
  return notifiedRecordedAt.some((at) => at >= f.changedAt) ? 'NOTIFIED' : 'OPEN';
};
