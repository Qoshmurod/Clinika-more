/**
 * Internal quality control with Westgard rules on one control material (one level). `history` is the earlier results
 * of the same material, newest first; the new value is checked together with them.
 *   1-2s warning: one value beyond ±2 SD
 *   1-3s reject:  one value beyond ±3 SD
 *   2-2s reject:  two values in a row beyond 2 SD on the same side
 *   R-4s reject:  two values in a row more than 4 SD apart (one above +2 SD, the other below −2 SD)
 *   4-1s reject:  four values in a row beyond 1 SD on the same side
 *   10x  reject:  ten values in a row on the same side of the mean
 */
export type QcStatus = 'OK' | 'WARNING' | 'REJECT';
export type WestgardRule = '1-2s' | '1-3s' | '2-2s' | 'R-4s' | '4-1s' | '10x';

export const zScore = (value: number, mean: number, sd: number): number => (sd > 0 ? (value - mean) / sd : 0);

const sameSide = (zs: number[], limit: number): boolean => zs.every((z) => z > limit) || zs.every((z) => z < -limit);

export const evaluateWestgard = (z: number, historyZ: number[]): { status: QcStatus; rules: WestgardRule[] } => {
  const series = [z, ...historyZ];
  const rules: WestgardRule[] = [];
  if (Math.abs(z) > 3) rules.push('1-3s');
  if (series.length >= 2 && sameSide(series.slice(0, 2), 2)) rules.push('2-2s');
  if (series.length >= 2) {
    const [a, b] = series;
    if ((a > 2 && b < -2) || (a < -2 && b > 2)) rules.push('R-4s');
  }
  if (series.length >= 4 && sameSide(series.slice(0, 4), 1)) rules.push('4-1s');
  if (series.length >= 10 && sameSide(series.slice(0, 10), 0)) rules.push('10x');
  if (rules.length) return { status: 'REJECT', rules };
  if (Math.abs(z) > 2) return { status: 'WARNING', rules: ['1-2s'] };
  return { status: 'OK', rules: [] };
};
