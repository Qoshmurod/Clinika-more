/** Reagent batches (lots) with expiry dates: first-expired-first-out consumption and expiry levels. Pure, for tests. */

export interface LotStock {
  id: string;
  /** YYYY-MM-DD; usable through that day */
  expiresOn: string;
  remaining: number;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Which lots an outgoing `quantity` comes from: `firstLotId` first (an expired batch being written off), then the
 * earliest expiry. `lots` must be in FEFO order (expiry, then receipt). What the lots cannot cover is `untracked`
 * (stock received before lots were recorded, or without an expiry date).
 */
export const fefoConsume = (lots: LotStock[], quantity: number, firstLotId?: string | null): { takes: { id: string; quantity: number }[]; untracked: number } => {
  const order = firstLotId ? [...lots.filter((l) => l.id === firstLotId), ...lots.filter((l) => l.id !== firstLotId)] : lots;
  let left = r3(quantity);
  const takes: { id: string; quantity: number }[] = [];
  for (const lot of order) {
    if (left <= 0) break;
    const take = r3(Math.min(lot.remaining, left));
    if (take <= 0) continue;
    takes.push({ id: lot.id, quantity: take });
    left = r3(left - take);
  }
  return { takes, untracked: Math.max(0, left) };
};

export const EXPIRY_SOON_DAYS = 30;

/** 0 fine, 1 expires within `soonDays` days (today included), 2 expired (the day after `expiresOn`). */
export const expiryLevel = (expiresOn: string, today: string, soonDays = EXPIRY_SOON_DAYS): 0 | 1 | 2 => {
  if (expiresOn < today) return 2;
  const days = (Date.parse(expiresOn) - Date.parse(today)) / 86_400_000;
  return days <= soonDays ? 1 : 0;
};

/** Days from `today` to `expiresOn` (negative once expired). */
export const daysLeft = (expiresOn: string, today: string): number => Math.round((Date.parse(expiresOn) - Date.parse(today)) / 86_400_000);
