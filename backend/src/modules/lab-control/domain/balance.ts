import { roundQty } from '../../reagents/domain/stock-level';

/** One period's sum of one movement kind (from reagent_movements grouped by month or day, type and source). */
export interface BalanceFlow {
  month: number; // period number, 1..periods (a month of the year, or a day of the month)
  type: 'IN' | 'OUT' | 'ADJUST';
  source: string | null;
  change: number; // signed, as stored
}

export interface BalanceTotals {
  received: number[];
  used: number[];
  receivedTotal: number;
  usedTotal: number;
  normUsed: number;
  manualUsed: number;
  writtenOff: number;
  /** Confirmed stock counts (negative = shortage on the shelf). */
  inventoryDiff: number;
  /** Corrections entered by hand. */
  otherAdjust: number;
  /** opening + received − used + adjustments; equals the stock at the end of the period. */
  closing: number;
}

/**
 * Kirim–chiqim–qoldiq of one item, laid out like the lab workbooks: 12 monthly columns for a year, or one column per
 * day for a month (`periods` = days in the month).
 */
export const aggregateBalance = (opening: number, flows: BalanceFlow[], periods = 12): BalanceTotals => {
  const received = Array.from({ length: periods }, () => 0);
  const used = Array.from({ length: periods }, () => 0);
  let normUsed = 0;
  let manualUsed = 0;
  let writtenOff = 0;
  let inventoryDiff = 0;
  let otherAdjust = 0;
  for (const f of flows) {
    const i = f.month - 1;
    if (i < 0 || i >= periods) continue;
    if (f.type === 'IN' && f.source === 'NORM') {
      // norm use given back (a result came out at an earlier stage): less usage, not a receipt
      used[i] -= f.change;
      normUsed -= f.change;
    } else if (f.type === 'IN') received[i] += f.change;
    else if (f.type === 'OUT') {
      used[i] -= f.change;
      if (f.source === 'NORM') normUsed -= f.change;
      else if (f.source === 'WRITEOFF') writtenOff -= f.change;
      else manualUsed -= f.change;
    } else if (f.source === 'INVENTORY') inventoryDiff += f.change;
    else otherAdjust += f.change;
  }
  const r = received.map(roundQty);
  const u = used.map(roundQty);
  const receivedTotal = roundQty(r.reduce((a, b) => a + b, 0));
  const usedTotal = roundQty(u.reduce((a, b) => a + b, 0));
  return {
    received: r,
    used: u,
    receivedTotal,
    usedTotal,
    normUsed: roundQty(normUsed),
    manualUsed: roundQty(manualUsed),
    writtenOff: roundQty(writtenOff),
    inventoryDiff: roundQty(inventoryDiff),
    otherAdjust: roundQty(otherAdjust),
    closing: roundQty(opening + receivedTotal - usedTotal + inventoryDiff + otherAdjust),
  };
};

/** A receipt with the price entered on it. */
export interface PricedReceipt {
  quantity: number;
  unitPrice: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The item's price for the sums of a report: the weighted average of the priced receipts up to the report's end
 * (Σ quantity × price ÷ Σ quantity). Null when no receipt has a price, so the sums stay empty instead of 0.
 */
export const averagePrice = (receipts: PricedReceipt[]): number | null => {
  let qty = 0;
  let sum = 0;
  for (const r of receipts) {
    if (!(r.quantity > 0) || !(r.unitPrice >= 0)) continue;
    qty += r.quantity;
    sum += r.quantity * r.unitPrice;
  }
  return qty > 0 ? round2(sum / qty) : null;
};

/** quantity × price in so‘m (2 decimals); null without a price. */
export const sumOf = (quantity: number, price: number | null): number | null => (price === null ? null : round2(quantity * price));
