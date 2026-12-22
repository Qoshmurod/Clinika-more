import { roundQty } from '../../reagents/domain/stock-level';

/** Norm deduction: take what the day's tests needed, never more than the stock; the rest is a shortfall to explain. */
export const normDeduction = (expected: number, stock: number): { deducted: number; shortfall: number } => {
  const want = roundQty(Math.max(0, expected));
  const deducted = roundQty(Math.min(want, Math.max(0, stock)));
  return { deducted, shortfall: roundQty(want - deducted) };
};

/** Σ amount per test × tests. */
export const expectedUse = (lines: { amount: number; tests: number }[]): number => roundQty(lines.reduce((sum, l) => sum + l.amount * l.tests, 0));

/** counted − system: negative = shortage. */
export const countDiff = (system: number, counted: number): number => roundQty(counted - system);

/** Shortage as a percent of the system stock (0 when there was none). */
export const shortagePercent = (system: number, counted: number): number => {
  const diff = countDiff(system, counted);
  if (diff >= 0 || system <= 0) return 0;
  return Math.round((-diff / system) * 10000) / 100;
};

/** Two-person rule: whoever counted / requested cannot confirm / approve it (a super admin is exempt). */
export const secondPersonOk = (firstUserId: string | null, user: { id: string; isSuperAdmin: boolean }): boolean =>
  user.isSuperAdmin || !firstUserId || firstUserId !== user.id;

/** Day list `from`..`to` inclusive (yyyy-mm-dd), at most `max` days. */
export const daysBetween = (from: string, to: string, max = 62): string[] => {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end && out.length < max) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
};

/** Norm amounts are kept with 6 decimals (0.008 kit, 0.00013 kg of dry medium per test). */
export const roundNorm = (n: number): number => Math.round(n * 1_000_000) / 1_000_000;

/**
 * Dry culture media (bacteriology): a test uses `liters` of prepared medium, made from `gramsPerLiter` of dry powder.
 * The stock holds the dry powder, so the use per test is liters × g/L, in grams or kilograms. Null for any other unit.
 */
export const mediumUnitDivisor = (unit: string): number | null => {
  const u = unit.trim().toLowerCase().replace(/\.$/, '');
  if (['g', 'gr', 'gramm', 'г', 'гр', 'грамм'].includes(u)) return 1;
  if (['kg', 'кг'].includes(u)) return 1000;
  return null;
};

export const mediumPerTest = (liters: number, gramsPerLiter: number, divisor: number): number => (liters * gramsPerLiter) / divisor;

/** Exact (unrounded) use of one norm line on a day: per-test amount × (patient tests + control runs). */
export const lineUse = (line: { perTest: number; tests: number; controls: number }): number => line.perTest * (line.tests + line.controls);

export const exactUse = (lines: { perTest: number; tests: number; controls: number }[]): number => roundNorm(lines.reduce((s, l) => s + lineUse(l), 0));

/**
 * What to take from stock now so that 3-decimal rounding never drifts over time: the rounded running total of the
 * exact expected use minus what earlier runs already accounted for (deducted + shortfall).
 */
export const roundedWant = (exactTotal: number, accounted: number): number => Math.max(0, roundQty(roundQty(exactTotal) - accounted));

/** Month index 0..11 → 12 zeros. */
export const emptyMonths = (): number[] => Array.from({ length: 12 }, () => 0);

/**
 * Less use than already taken (a test's result came out at an earlier stage after the day was deducted): what to
 * give back so the rounded running total matches again. The day's shortfall (never taken from stock) is cleared
 * first; only the rest goes back to stock, and never more than the day deducted.
 */
export const normGiveBack = (
  exactTotal: number,
  accounted: number,
  dayShortfall: number,
  dayDeducted: number,
): { total: number; fromShortfall: number; toStock: number } => {
  const over = roundQty(accounted - roundQty(exactTotal));
  if (!(over > 0)) return { total: 0, fromShortfall: 0, toStock: 0 };
  const fromShortfall = roundQty(Math.min(over, Math.max(0, dayShortfall)));
  const toStock = roundQty(Math.min(over - fromShortfall, Math.max(0, dayDeducted)));
  return { total: roundQty(fromShortfall + toStock), fromShortfall, toStock };
};
