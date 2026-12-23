import { ConflictException } from '@nestjs/common';
import { EntityManager, IsNull, MoreThan, Not } from 'typeorm';
import { sumMoney } from '../../common/utils/money.util';
import { OnlineFiscalReceipt } from './entities/online-fiscal-receipt.entity';
import { OnlinePayment, OnlineProvider, OnlineState } from './entities/online-payment.entity';

/**
 * Checks the desk makes before changing a payment. The caller holds the payment's row lock, and provider callbacks
 * take the same lock first, so the answer cannot change before the caller commits.
 */
export const heldOnline = (manager: EntityManager, paymentId: string, now: Date = new Date()): Promise<OnlinePayment | null> =>
  manager.getRepository(OnlinePayment).findOne({ where: { paymentId, state: OnlineState.CREATED, heldUntil: MoreThan(now) }, order: { createdAt: 'DESC' } });

/** The patient is paying through Payme / Click right now. */
export const assertNotHeldOnline = async (manager: EntityManager, paymentId: string): Promise<void> => {
  if (await heldOnline(manager, paymentId)) {
    throw new ConflictException({ code: 'ONLINE_PAYMENT_PENDING', message: 'This payment is being paid online — wait for it or release it first' });
  }
};

/** Money received through a provider cannot be corrected or deleted at the desk: the provider's records would no longer match. */
export const assertNoOnlineMoney = async (manager: EntityManager, paymentId: string): Promise<void> => {
  if (await manager.getRepository(OnlinePayment).exists({ where: { paymentId, state: OnlineState.PERFORMED } })) {
    throw new ConflictException({ code: 'ONLINE_PAYMENT_LOCKED', message: 'Money was received online — refund it instead of changing or deleting the payment' });
  }
};

/** Money paid through Payme and not returned: Payme reports its refunds itself, so the desk must not book them too. */
export const paymeMoney = async (manager: EntityManager, paymentId: string): Promise<number> => {
  const rows = await manager.getRepository(OnlinePayment).find({ where: { paymentId, provider: OnlineProvider.PAYME, state: OnlineState.PERFORMED } });
  return sumMoney(rows.map((r) => r.amount));
};

/** Fiscal receipts of the money a payment still holds (a returned payment's receipt is not printed again). */
export const fiscalReceiptUrls = async (manager: EntityManager, paymentId: string): Promise<string[]> => {
  const rows = await manager.getRepository(OnlineFiscalReceipt).find({
    where: { type: 'PERFORM', url: Not(IsNull()), onlinePayment: { paymentId, state: OnlineState.PERFORMED } },
    order: { receivedAt: 'ASC' },
  });
  return rows.map((r) => r.url!);
};
