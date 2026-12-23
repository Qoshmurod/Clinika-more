import { PaymentMethod, PaymentStatus } from '../../common/constants/enums';

export interface Receipt {
  hospitalName: string;
  hospitalPhone: string;
  hospitalAddress: string;
  header: string;
  footer: string;
  receiptNumber: string;
  date: string;
  patientName: string;
  patientCode: string;
  items: { name: string; price: number; quantity: number; amount: number; unit?: string | null; measure?: number | null; packageName?: string | null }[];
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  method: PaymentMethod;
  contractNumber: string | null;
  validUntil: string | null;
  status: PaymentStatus;
  cashier: string;
  tickets: { ticketNumber: string; roomNumber: string | null; doctorName: string; departmentName: string; services: string[] }[];
  /** Lab results bot link and its QR (PNG data URL) — set when the bot runs and a service issues a result. */
  telegramBotUrl: string | null;
  telegramQr: string | null;
  /** Fiscal receipts Payme issued for this payment: the tax authority's page and its QR (PNG data URL). */
  fiscal: { url: string; qr: string }[];
}
