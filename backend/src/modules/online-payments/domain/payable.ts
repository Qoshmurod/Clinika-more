import { PaymentMethod } from '../../../common/constants/enums';
import { Payment } from '../../payments/entities/payment.entity';
import { FINAL_PAYMENT_STATUSES } from '../../payments/domain/payment-status';

export type NotPayableReason = 'CLOSED' | 'PAID' | 'CONTRACT';

/** Why a payment cannot be paid online; null = it can. Contract money is billed by the contract, not by the patient. */
export const notPayable = (p: Pick<Payment, 'deletedAt' | 'status' | 'method' | 'patientContractId' | 'remainingAmount'>): NotPayableReason | null => {
  if (p.deletedAt || FINAL_PAYMENT_STATUSES.includes(p.status)) return 'CLOSED';
  if (p.patientContractId || p.method === PaymentMethod.CONTRACT) return 'CONTRACT';
  if (p.remainingAmount <= 0) return 'PAID';
  return null;
};
