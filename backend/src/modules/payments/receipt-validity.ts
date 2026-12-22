/** Last day (inclusive, YYYY-MM-DD in the clinic timezone) the receipt is valid: its unfinished tickets can still be moved to today. */
export const receiptValidUntil = (paidAt: Date, timezone: string, days: number): string => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: timezone || 'Asia/Tashkent' }).format(paidAt);
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
