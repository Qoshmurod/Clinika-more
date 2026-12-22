import { PatientContractStatus, PaymentStatus } from '../../../common/constants/enums';

/**
 * Why a cancelled ticket cannot return to the queue, or null when it can. A ticket cancelled together with its payment
 * or package contract would otherwise give a service nobody paid for.
 */
export const restoreBlock = (
  payment: { status: PaymentStatus; deletedAt?: Date | null } | null,
  contractStatus: PatientContractStatus | null,
): string | null => {
  if (!payment) return null;
  if (payment.deletedAt) return 'The payment of this ticket was deleted, so the ticket cannot be restored';
  if (payment.status === PaymentStatus.REFUNDED || payment.status === PaymentStatus.CANCELLED) {
    return 'The payment of this ticket was refunded or cancelled, so the ticket cannot be restored';
  }
  if (contractStatus === PatientContractStatus.CANCELLED) return 'The contract of this ticket was cancelled, so the ticket cannot be restored';
  return null;
};
