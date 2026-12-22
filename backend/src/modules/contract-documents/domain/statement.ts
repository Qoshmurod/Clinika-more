import { roundMoney, sumMoney } from '../../../common/utils/money.util';

/** First and last day of a YYYY-MM month. */
export const monthBounds = (month: string): { from: string; to: string } => {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
};

/** The month before the one containing `day` (YYYY-MM-DD) — the default period of a monthly act. */
export const previousMonth = (day: string): string => {
  const [y, m] = day.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

export const MONTH_NAMES_UZ = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
export const monthLabel = (month: string): string => `${month.slice(0, 4)}-yil ${MONTH_NAMES_UZ[Number(month.slice(5, 7)) - 1]}`;

/** "SH-2026/045" + 2026-12 → "SH-2026-045-202612": the document number, the same every time it is printed. */
export const documentNumber = (prefix: string, contractNumber: string, month: string): string =>
  `${prefix}-${contractNumber.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}-${month.replace('-', '')}`;

/** VAT included in a gross amount at `percent` (0 → 0). */
export const vatOf = (gross: number, percent: number): number => (percent > 0 ? roundMoney((gross * percent) / (100 + percent)) : 0);

export interface ReconciliationEntry {
  day: string;
  text: string;
  debit: number;
  credit: number;
}

/** Opening balance + entries → closing balance; positive = the organization owes the clinic. */
export const closingBalance = (opening: number, entries: Pick<ReconciliationEntry, 'debit' | 'credit'>[]): number =>
  roundMoney(opening + sumMoney(entries.map((e) => e.debit)) - sumMoney(entries.map((e) => e.credit)));
