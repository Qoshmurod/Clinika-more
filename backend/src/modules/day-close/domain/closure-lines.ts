import { BadRequestException } from '@nestjs/common';
import { PaymentMethod, PaymentTransactionType } from '../../../common/constants/enums';
import { roundMoney } from '../../../common/utils/money.util';

/** Excel / closure label of a line that confirms the payment's money of one method (not a single service). */
export const PAYMENT_LINE_LABEL = "To'lov bo'yicha";
/** Label of a line of a method whose day net is negative: money paid out today (a refund of an earlier payment). */
export const REFUND_LINE_LABEL = 'Qaytarildi';

export type DayByMethod = Partial<Record<PaymentMethod, number>>;

/** What the closure check needs to know about one payment of the day. */
export interface DayClosePaymentLite {
  paymentId: string;
  /** Signed net money of the day per movement method (spec §4.2, ruling R2: may be negative). */
  dayByMethod: DayByMethod;
  items: { paymentItemId: string; label: string }[];
}

export interface ClosureLineInput {
  paymentId: string;
  method: PaymentMethod;
  paymentItemId?: string | null;
  amount: number;
}

export interface ResolvedLine {
  paymentId: string;
  method: PaymentMethod;
  paymentItemId: string | null;
  amount: number;
  label: string;
}

/** A finite amount with at most 2 decimals; the sign is checked against the day net. */
const isMoney = (v: number): boolean => Number.isFinite(v) && Math.abs(roundMoney(v) - v) < 1e-9;

/**
 * The amount a (payment, method) may be confirmed with, from its signed day net (ruling R2): net > 0 → 0 ≤ Σ ≤ net;
 * net < 0 (a refund paid out today for an earlier payment) → net ≤ Σ ≤ 0; net = 0 → only 0.
 */
export const withinDayNet = (amount: number, net: number): boolean => (net >= 0 ? amount >= 0 && amount <= net : amount <= 0 && amount >= net);

/**
 * Day net per movement method: PAYMENT − REFUND of that method, signed (ruling R2) — a refund today of an earlier-day
 * payment makes it negative, so the closure, the dashboard and the revenue report all count the same cash.
 * A payment created on the day without money gets `{ [payment.method]: 0 }` so it can still be confirmed with 0.
 */
export const computeDayByMethod = (
  txs: { type: PaymentTransactionType; method: PaymentMethod; amount: number }[],
  createdOnDay: boolean,
  paymentMethod: PaymentMethod,
): DayByMethod => {
  const net: DayByMethod = {};
  for (const tx of txs) {
    const signed = tx.type === PaymentTransactionType.PAYMENT ? tx.amount : -tx.amount;
    net[tx.method] = roundMoney((net[tx.method] ?? 0) + signed);
  }
  if (createdOnDay && !Object.keys(net).length) net[paymentMethod] = 0;
  return net;
};

/**
 * Services may be confirmed one by one only when the day's money is a single method with net > 0 (ruling R2): any other
 * method with money in or out (net ≠ 0) makes the payment mixed; a negative or zero net is confirmed per method only.
 */
export const allowsItemLines = (dayByMethod: DayByMethod, method: PaymentMethod): boolean =>
  (dayByMethod[method] ?? 0) > 0 && Object.entries(dayByMethod).every(([m, net]) => m === method || (net ?? 0) === 0);

/**
 * Checks the cashier's confirmed lines against the day (spec §4.4 + ruling R2): known payment and method, an item line
 * only for a single method with net > 0, ≤ 2 decimals, each amount and Σ per (payment, method) within the signed day
 * net. Duplicates collapse to the first.
 */
export const validateClosureLines = (day: DayClosePaymentLite[], lines: ClosureLineInput[]): ResolvedLine[] => {
  if (!lines.length) throw new BadRequestException('Select at least one line');
  const byId = new Map(day.map((p) => [p.paymentId, p]));
  const seen = new Set<string>();
  const resolved: ResolvedLine[] = [];
  const sums = new Map<string, number>();

  for (const line of lines) {
    const payment = byId.get(line.paymentId);
    if (!payment) throw new BadRequestException(`Payment ${line.paymentId} is not part of this day`);
    const net = payment.dayByMethod[line.method];
    if (net === undefined) throw new BadRequestException(`Payment ${line.paymentId} has no ${line.method} money on this day`);
    if (!isMoney(line.amount) || !withinDayNet(line.amount, net)) {
      throw new BadRequestException(`Invalid amount ${line.amount} for payment ${line.paymentId} (${line.method}, day net ${net})`);
    }
    const paymentItemId = line.paymentItemId ?? null;
    let label = net < 0 ? REFUND_LINE_LABEL : PAYMENT_LINE_LABEL;
    if (paymentItemId) {
      const item = payment.items.find((i) => i.paymentItemId === paymentItemId);
      if (!item) throw new BadRequestException(`Item ${paymentItemId} does not belong to payment ${line.paymentId}`);
      if (!allowsItemLines(payment.dayByMethod, line.method)) {
        throw new BadRequestException(
          `Payment ${line.paymentId} has no single-method money on this day (mixed methods, a refund or no money) — confirm it per method, not per service`,
        );
      }
      label = item.label;
    }
    const key = `${line.paymentId}:${line.method}:${paymentItemId ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const sumKey = `${line.paymentId}:${line.method}`;
    const sum = roundMoney((sums.get(sumKey) ?? 0) + line.amount);
    if (!withinDayNet(sum, net)) throw new BadRequestException(`Lines of payment ${line.paymentId} (${line.method}) go beyond the day net ${net}`);
    sums.set(sumKey, sum);
    resolved.push({ paymentId: line.paymentId, method: line.method, paymentItemId, amount: roundMoney(line.amount), label });
  }
  return resolved;
};
