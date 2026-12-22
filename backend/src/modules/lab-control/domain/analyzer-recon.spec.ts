import { analyzerDay, counterEntryError } from './analyzer-recon';

describe('analyzer reconciliation', () => {
  const entry = { readingStart: 1000, readingEnd: 1060, qcRuns: 4, repeatRuns: 2 };

  it('checks the entry', () => {
    expect(counterEntryError(entry)).toBeNull();
    expect(counterEntryError({ ...entry, readingEnd: 999 })).toBe('END_BEFORE_START');
    expect(counterEntryError({ ...entry, qcRuns: 1.5 })).toBe('NOT_WHOLE');
    expect(counterEntryError({ ...entry, qcRuns: 50, repeatRuns: 20 })).toBe('TOO_MANY_CONTROLS');
  });

  it('no gap when every patient run is registered', () => {
    expect(analyzerDay(entry, 1000, 54, 0, 0)).toEqual({ runs: 60, patientRuns: 54, registered: 54, unpaid: 0, gap: 0, missingBefore: 0, flagged: false });
  });

  it('flags unregistered runs above the tolerance', () => {
    expect(analyzerDay(entry, 1000, 50, 1, 0)).toMatchObject({ gap: 4, flagged: true });
    expect(analyzerDay(entry, 1000, 50, 1, 5)).toMatchObject({ gap: 4, flagged: false });
  });

  it('a negative gap (registered, not run) is shown but not flagged', () => {
    expect(analyzerDay(entry, 1000, 60, 0, 0)).toMatchObject({ gap: -6, flagged: false });
  });

  it('flags a counter jump between days, not a reset', () => {
    expect(analyzerDay(entry, 990, 54, 0, 0)).toMatchObject({ missingBefore: 10, flagged: true });
    expect(analyzerDay(entry, 5000, 54, 0, 0)).toMatchObject({ missingBefore: 0, flagged: false });
    expect(analyzerDay(entry, null, 54, 0, 0)).toMatchObject({ missingBefore: 0 });
  });
});
