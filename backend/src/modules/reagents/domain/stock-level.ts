/** Low-stock rule for reagents: 0 ok, 1 at or below the minimum, 2 out of stock. */
export type StockLevel = 0 | 1 | 2;
export const STOCK_LEVEL = { OK: 0, LOW: 1, OUT: 2 } as const;

/** Quantities are kept with 3 decimals; round so float noise never leaves 0.30000000004 in stock. */
export const roundQty = (n: number): number => Math.round(n * 1000) / 1000;

export const stockLevel = (quantity: number, minQuantity: number): StockLevel => {
  if (quantity <= 0) return STOCK_LEVEL.OUT;
  if (minQuantity > 0 && quantity <= minQuantity) return STOCK_LEVEL.LOW;
  return STOCK_LEVEL.OK;
};

/**
 * The new stock after a movement, or an error key. IN adds, OUT takes (never below zero), ADJUST sets the counted
 * amount. `change` is what the movement row stores (signed, never zero).
 */
export const applyMovement = (
  current: number,
  type: 'IN' | 'OUT' | 'ADJUST',
  amount: number,
): { change: number; balance: number } | { error: 'NOT_ENOUGH' | 'NO_CHANGE' } => {
  let balance: number;
  if (type === 'IN') balance = current + amount;
  else if (type === 'OUT') {
    if (amount > current + 1e-9) return { error: 'NOT_ENOUGH' };
    balance = current - amount;
  } else balance = amount;
  balance = roundQty(Math.max(0, balance));
  const change = roundQty(balance - current);
  if (change === 0) return { error: 'NO_CHANGE' };
  return { change, balance };
};

/** Alert only when the level rises above the last level alerted (same rule as contract balance alerts). */
export const stockAlertToSend = (current: StockLevel, alerted: number): StockLevel | null =>
  current > alerted && current > 0 ? current : null;
