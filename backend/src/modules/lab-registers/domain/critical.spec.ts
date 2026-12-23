import { CriticalItem, criticalItem, criticalState, criticalText, hasNewCritical } from './critical';

const test = { id: 't1', name: 'X', unit: 'u' };
const range = { criticalLow: 2, criticalHigh: 6 };
const item = (over: Partial<CriticalItem> = {}): CriticalItem => ({ testId: 't1', name: 'X', value: 7, unit: 'u', flag: 'HH', limit: 6, ...over });

describe('critical values', () => {
  it('takes only values beyond a critical limit, with the limit that was passed', () => {
    expect(criticalItem(test, 7, 'HH', range)).toEqual(item());
    expect(criticalItem(test, 1, 'LL', range)).toEqual(item({ value: 1, flag: 'LL', limit: 2 }));
    expect(criticalItem(test, 5, 'H', range)).toBeNull();
    expect(criticalItem(test, null, null, range)).toBeNull();
    expect(criticalItem(test, 7, 'HH', null)).toBeNull();
  });

  it('asks again for a new or different critical value, not for the same or a removed one', () => {
    expect(hasNewCritical([], [item()])).toBe(true);
    expect(hasNewCritical([item()], [item()])).toBe(false);
    expect(hasNewCritical([item()], [item({ value: 8 })])).toBe(true);
    expect(hasNewCritical([item(), item({ testId: 't2' })], [item()])).toBe(false);
  });

  it('an acknowledgement before the last change does not count', () => {
    const changedAt = new Date('2026-01-01T10:00:00Z');
    expect(criticalState({ withdrawnAt: null, changedAt }, [])).toBe('OPEN');
    expect(criticalState({ withdrawnAt: null, changedAt }, [new Date('2026-01-01T09:00:00Z')])).toBe('OPEN');
    expect(criticalState({ withdrawnAt: null, changedAt }, [new Date('2026-01-01T10:05:00Z')])).toBe('ACKNOWLEDGED');
    expect(criticalState({ withdrawnAt: changedAt, changedAt }, [])).toBe('WITHDRAWN');
  });

  it('prints the value with the limit it passed', () => {
    expect(criticalText(item())).toBe('X: 7 u (> 6)');
    expect(criticalText(item({ value: 1, flag: 'LL', limit: 2, unit: null }))).toBe('X: 1 (< 2)');
  });
});
