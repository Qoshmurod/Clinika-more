import { roundMoney } from '../../../common/utils/money.util';

/**
 * Splits a package price over its services in proportion to their list prices: whole sums when the package price is
 * whole (else tiyin). The last line takes the rounding difference, so the lines always add up to the package price
 * exactly. With all list prices 0 the price is split evenly.
 */
export const allocatePackagePrice = (packagePrice: number, listPrices: number[]): number[] => {
  if (!listPrices.length) return [];
  const total = listPrices.reduce((a, b) => a + b, 0);
  const shares = listPrices.map((p) => (total > 0 ? p / total : 1 / listPrices.length));
  const whole = Number.isInteger(packagePrice);
  const amounts = shares.map((s) => (whole ? Math.round(packagePrice * s) : roundMoney(packagePrice * s)));
  const used = amounts.slice(0, -1).reduce((a, b) => roundMoney(a + b), 0);
  amounts[amounts.length - 1] = roundMoney(packagePrice - used);
  return amounts;
};

/** The checkout lines of one package must be exactly its services, each once. */
export const sameServiceSet = (packageServiceIds: string[], lineServiceIds: string[]): boolean => {
  if (packageServiceIds.length !== lineServiceIds.length) return false;
  const a = [...packageServiceIds].sort();
  const b = [...lineServiceIds].sort();
  return a.every((id, i) => id === b[i]);
};
