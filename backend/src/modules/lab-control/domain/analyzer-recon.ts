/**
 * Analyzer counter vs registered tests. The laborant writes the analyzer's cumulative counter at the start and the end
 * of the day plus the control (QC / calibration) and repeat runs; everything else the analyzer did must be a
 * registered test. A positive gap = runs nobody registered (a test done without the cash desk).
 */
export interface CounterEntry {
  readingStart: number;
  readingEnd: number;
  qcRuns: number;
  repeatRuns: number;
}

export interface AnalyzerDay {
  /** readingEnd − readingStart. */
  runs: number;
  /** runs − QC − repeats: runs that should be patients' tests. */
  patientRuns: number;
  /** Registered test runs of that day (tickets not cancelled), paid or not. */
  registered: number;
  /** Registered but not paid (unpaid, refunded, deleted payment). */
  unpaid: number;
  /** patientRuns − registered. Positive: unregistered runs; negative: registered tests the analyzer did not run. */
  gap: number;
  /** Counter jumped between the previous day's end and this day's start: runs recorded on no day. */
  missingBefore: number;
  /** gap above the tolerance, or a counter jump: needs the lab head's attention. */
  flagged: boolean;
}

export const counterEntryError = (e: CounterEntry): string | null => {
  for (const v of [e.readingStart, e.readingEnd, e.qcRuns, e.repeatRuns]) if (!Number.isInteger(v) || v < 0) return 'NOT_WHOLE';
  if (e.readingEnd < e.readingStart) return 'END_BEFORE_START';
  if (e.qcRuns + e.repeatRuns > e.readingEnd - e.readingStart) return 'TOO_MANY_CONTROLS';
  return null;
};

export const analyzerDay = (
  e: CounterEntry,
  previousEnd: number | null,
  registered: number,
  unpaid: number,
  tolerance: number,
): AnalyzerDay => {
  const runs = e.readingEnd - e.readingStart;
  const patientRuns = runs - e.qcRuns - e.repeatRuns;
  const gap = patientRuns - registered;
  // a counter reset (new counter lower than yesterday's end) is not a jump
  const missingBefore = previousEnd !== null && e.readingStart > previousEnd ? e.readingStart - previousEnd : 0;
  return { runs, patientRuns, registered, unpaid, gap, missingBefore, flagged: gap > tolerance || missingBefore > 0 };
};
