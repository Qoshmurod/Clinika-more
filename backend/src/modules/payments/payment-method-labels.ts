import { PaymentMethod } from '../../common/constants/enums';

/**
 * Uzbek method labels printed on official documents (receipt, payments export, day-close Excel).
 * A leaf module on purpose: day-close imports it without importing the payments service (no import cycle).
 */
export const METHOD_LABELS_UZ: Record<PaymentMethod, string> = {
  [PaymentMethod.CASH]: 'NAQD',
  [PaymentMethod.CARD]: 'KARTA',
  [PaymentMethod.TRANSFER]: "O'TKAZMA",
  [PaymentMethod.CONTRACT]: 'SHARTNOMA',
};
