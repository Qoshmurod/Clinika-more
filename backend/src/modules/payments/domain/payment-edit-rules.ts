import { PaymentStatus, QueueStatus } from '../../../common/constants/enums';

/** Why a payment cannot be edited (sent to the client as `details.reason` of `409 PAYMENT_NOT_EDITABLE`). */
export type EditBlockReason = 'DELETED' | 'CANCELLED' | 'CONTRACT_PAYMENT' | 'REFUNDED' | 'LATER_MOVEMENTS' | 'MULTIPLE_MOVEMENTS';

export interface EditablePaymentFacts {
  status: PaymentStatus;
  refundedAmount: number;
  patientContractId: string | null;
  deletedAt: Date | null;
  /** Clinic-local day (YYYY-MM-DD) the payment was created on. */
  createdDay: string;
  /** Clinic-local day of every money movement. */
  txDays: string[];
  /** Number of PAYMENT movements. */
  paymentTxCount: number;
}

export interface EditChange {
  items: boolean;
  /** Method or paid amount changes → the single movement is corrected in place. */
  money: boolean;
}

export type EditCheck = { ok: true } | { ok: false; reason: EditBlockReason };

/**
 * Spec D6 / §5.3: only a same-day, unrefunded, ordinary payment is editable; method / amount only while it has at most
 * one PAYMENT movement (that movement is corrected in place — merging movements of different kinds would lose history).
 */
export const checkEditable = (p: EditablePaymentFacts, change: EditChange): EditCheck => {
  if (p.deletedAt) return { ok: false, reason: 'DELETED' };
  if (p.status === PaymentStatus.CANCELLED) return { ok: false, reason: 'CANCELLED' };
  if (p.patientContractId) return { ok: false, reason: 'CONTRACT_PAYMENT' };
  if (p.refundedAmount > 0) return { ok: false, reason: 'REFUNDED' };
  if (p.txDays.some((day) => day !== p.createdDay)) return { ok: false, reason: 'LATER_MOVEMENTS' };
  if (change.money && p.paymentTxCount > 1) return { ok: false, reason: 'MULTIPLE_MOVEMENTS' };
  return { ok: true };
};

const UNSTARTED: readonly QueueStatus[] = [QueueStatus.WAITING, QueueStatus.CANCELLED];

/** Services may change only while no ticket was called and no visit exists (the tickets are then re-issued). */
export const checkTicketsChangeable = (tickets: { status: QueueStatus; hasVisit: boolean }[]): boolean =>
  tickets.every((t) => UNSTARTED.includes(t.status) && !t.hasVisit);
