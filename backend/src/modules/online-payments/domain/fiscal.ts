import { FiscalReceiptType } from '../entities/online-fiscal-receipt.entity';
import { toTiyin } from './pay-links';

/** A payment line with the codes of its service. */
export interface FiscalLine {
  name: string;
  price: number;
  quantity: number;
  amount: number;
  /** MXIK (IKPU): 17 digits from tasnif.soliq.uz. */
  code: string | null;
  packageCode: string | null;
}

export interface PaymeItem {
  title: string;
  /** Tiyin, for one unit. */
  price: number;
  count: number;
  code: string;
  package_code: string;
  vat_percent: number;
}

/** Names of the charged services that cannot go on a fiscal receipt yet. */
export const missingFiscalCodes = (lines: FiscalLine[]): string[] => [...new Set(lines.filter((l) => l.amount > 0 && (!l.code || !l.packageCode)).map((l) => l.name))];

/**
 * Splits `amount` over the lines in proportion to their price. The parts are whole tiyin and add up to `amount` exactly
 * (largest remainder), because the provider refuses a receipt whose items differ from the charge.
 */
export const splitAmount = (amount: number, weights: number[]): number[] => {
  const total = weights.reduce((s, w) => s + w, 0);
  if (total <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (amount * w) / total);
  const parts = exact.map(Math.floor);
  const left = amount - parts.reduce((s, p) => s + p, 0);
  const byRemainder = exact.map((e, i) => ({ i, rest: e - parts[i] })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of byRemainder.slice(0, left)) parts[i] += 1;
  return parts;
};

/**
 * `detail` of CheckPerformTransaction: https://developer.help.paycom.uz/metody-merchant-api/checkperformtransaction/
 * A line keeps its quantity only when it is charged in full at its list price; a part payment, a package share and a
 * measured service are one unit at the charged sum.
 */
export const paymeDetail = (lines: FiscalLine[], amount: number, vatPercent: number): { receipt_type: 0; items: PaymeItem[] } => {
  const parts = splitAmount(toTiyin(amount), lines.map((l) => toTiyin(l.amount)));
  const items = lines.flatMap((l, i): PaymeItem[] => {
    if (!parts[i]) return [];
    const whole = l.quantity > 1 && parts[i] === toTiyin(l.price) * l.quantity;
    return [{ title: l.name, price: whole ? toTiyin(l.price) : parts[i], count: whole ? l.quantity : 1, code: l.code!, package_code: l.packageCode!, vat_percent: vatPercent }];
  });
  return { receipt_type: 0, items };
};

export interface FiscalData {
  type: FiscalReceiptType;
  statusCode: number | null;
  message: string | null;
  receiptId: string | null;
  terminalId: string | null;
  fiscalSign: string | null;
  url: string | null;
  fiscalDate: string | null;
}

const text = (v: unknown, max: number): string | null => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) || null : null);

/** Only a web address may become a link on the receipt. */
const webAddress = (v: unknown): string | null => {
  if (typeof v !== 'string' || v.length > 1000 || !URL.canParse(v)) return null;
  return ['https:', 'http:'].includes(new URL(v).protocol) ? v : null;
};

/** Reads SetFiscalData; returns the name of the first bad parameter instead when it cannot. */
export const readFiscalData = (params: Record<string, unknown>): FiscalData | { bad: string } => {
  const { type, fiscal_data: data } = params;
  if (type !== 'PERFORM' && type !== 'CANCEL') return { bad: 'type' };
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return { bad: 'fiscal_data' };
  const d = data as Record<string, unknown>;
  const status = Number(d.status_code ?? NaN);
  return {
    type,
    statusCode: Number.isInteger(status) && Math.abs(status) < 2 ** 31 ? status : null,
    message: text(d.message, 500),
    receiptId: text(d.receipt_id, 64),
    terminalId: text(d.terminal_id, 64),
    fiscalSign: text(d.fiscal_sign, 64),
    url: webAddress(d.qr_code_url),
    fiscalDate: text(d.date, 32),
  };
};
