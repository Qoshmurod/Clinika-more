/**
 * Organization contract balance: the contract amount agreed with the organization against what its CONTRACT payments
 * used (total minus refunds of live payments). No amount = no limit and no alerts.
 */
export type BalanceLevel = 0 | 1 | 2;

/** 0 = fine, 1 = `alertPercent` reached (running low), 2 = used up (nothing or less than nothing left). */
export const BALANCE_LEVEL = { OK: 0, LOW: 1, EXHAUSTED: 2 } as const;

export const DEFAULT_ALERT_PERCENT = 80;

export interface ContractBalance {
  amountLimit: number;
  used: number;
  remaining: number;
  /** Share used, 0–100+ (may pass 100 when payments went over the amount), one decimal. */
  usedPercent: number;
  level: BalanceLevel;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export const contractBalance = (amountLimit: number | null, used: number, alertPercent: number): ContractBalance | null => {
  if (amountLimit === null || amountLimit === undefined) return null;
  const spent = round2(Math.max(0, used));
  const remaining = round2(amountLimit - spent);
  const usedPercent = amountLimit > 0 ? Math.round((spent / amountLimit) * 1000) / 10 : spent > 0 ? 100 : 0;
  // the level uses the exact share (the rounded percent would call 79.99999% "80%")
  const low = amountLimit > 0 ? spent * 100 >= amountLimit * alertPercent : true;
  const level: BalanceLevel = remaining <= 0 ? BALANCE_LEVEL.EXHAUSTED : low ? BALANCE_LEVEL.LOW : BALANCE_LEVEL.OK;
  return { amountLimit, used: spent, remaining, usedPercent, level };
};

/**
 * Which alert to send now, given the level already alerted: only a rise sends (once per level). A fall (amount raised,
 * payments refunded) returns null but the caller lowers the stored level so the alert can fire again later.
 */
export const alertToSend = (current: BalanceLevel, alerted: number): BalanceLevel | null =>
  current > alerted && current > BALANCE_LEVEL.OK ? current : null;
