import { Injectable } from '@nestjs/common';
import { randomInt } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { runAsSystem, runInBranch } from '../../common/branch-scope/branch-scope';
import { AuditAction, PaymentMethod, PaymentStatus, QueueStatus } from '../../common/constants/enums';
import { RequestMeta } from '../../common/types/auth.types';
import { formatMoney } from '../../common/utils/money.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { ControlAlertsService } from '../control-alerts/control-alerts.service';
import { refundableAmount } from '../payments/domain/payment-status';
import { Payment } from '../payments/entities/payment.entity';
import { PaymentsService } from '../payments/payments.service';
import { QueueTicket } from '../queues/entities/queue-ticket.entity';
import { QueuesService } from '../queues/queues.service';
import { RealtimeService } from '../realtime/realtime.service';
import { TelegramBotService } from '../telegram-bot/telegram-bot.service';
import { FiscalData } from './domain/fiscal';
import { notPayable } from './domain/payable';
import { OnlineFiscalReceipt } from './entities/online-fiscal-receipt.entity';
import { OnlinePayment, OnlinePaymentOrder, OnlineProvider, OnlineState } from './entities/online-payment.entity';

export const PROVIDER_LABEL: Record<OnlineProvider, string> = { [OnlineProvider.PAYME]: 'Payme', [OnlineProvider.CLICK]: 'Click' };

/** Codes of the cancel reason column (the Payme list; Click cancellations use the same ones). */
export const CANCEL_REASON = { FAILED: 3, TIMEOUT: 4 } as const;

const ORDER_NO_DIGITS = 10;

export interface NewOnlinePayment {
  provider: OnlineProvider;
  externalId: string;
  payment: Payment;
  amount: number;
  isTest: boolean;
  providerTime: Date;
  heldUntil: Date;
}

/** What to announce once the transaction of a callback is committed. */
export interface OnlineChange {
  paymentId: string;
  status: PaymentStatus;
  becamePaid: boolean;
  tickets: QueueTicket[];
  refund: { receiptNumber: string; amount: number; provider: OnlineProvider } | null;
}

/**
 * The part Payme and Click share: order numbers, provider transactions and booking their money through the same
 * `applyPayment` / `applyRefund` the desk uses. Every method runs inside the caller's DB transaction, and the caller
 * locks the payment row first and the provider transaction second.
 */
@Injectable()
export class OnlineLedgerService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly payments: PaymentsService,
    private readonly queues: QueuesService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
    private readonly telegramBot: TelegramBotService,
    private readonly alerts: ControlAlertsService,
  ) {}

  /** The payment's public order number; created on the first call. */
  async orderNo(paymentId: string): Promise<string> {
    const repo = this.dataSource.getRepository(OnlinePaymentOrder);
    for (let attempt = 0; ; attempt += 1) {
      const found = await repo.findOne({ where: { paymentId } });
      if (found) return found.orderNo;
      const orderNo = String(randomInt(10 ** (ORDER_NO_DIGITS - 1), 10 ** ORDER_NO_DIGITS));
      // A concurrent request or a taken number inserts nothing; the next round reads or draws again
      await repo.createQueryBuilder().insert().values({ paymentId, orderNo }).orIgnore().execute();
      if (attempt >= 5) throw new Error('Cannot allocate an online order number');
    }
  }

  /**
   * A provider names a payment by its order number or by its own transaction id, never by a branch: finds the branch and runs
   * the work inside it, so the money, the audit log and the notices belong there. An unknown payment is answered by the work
   * itself, which then finds nothing.
   */
  async inBranchOf<T>(provider: OnlineProvider, ref: { orderNo?: string; externalId?: string }, work: () => Promise<T>): Promise<T> {
    const branchId = await runAsSystem(async () => {
      const tx = ref.externalId ? await this.dataSource.getRepository(OnlinePayment).findOne({ where: { provider, externalId: ref.externalId }, select: { id: true, branchId: true } }) : null;
      if (tx) return tx.branchId;
      const order = ref.orderNo ? await this.dataSource.getRepository(OnlinePaymentOrder).findOne({ where: { orderNo: ref.orderNo } }) : null;
      return order?.branchId ?? null;
    });
    return branchId ? runInBranch(branchId, work) : runAsSystem(work);
  }

  orderNoOf(manager: EntityManager, paymentId: string): Promise<OnlinePaymentOrder | null> {
    return manager.getRepository(OnlinePaymentOrder).findOne({ where: { paymentId } });
  }

  /** Locked payment of an order number, deleted ones included (they are reported as closed). */
  async lockByOrderNo(manager: EntityManager, orderNo: string): Promise<Payment | null> {
    const order = await manager.getRepository(OnlinePaymentOrder).findOne({ where: { orderNo } });
    return order ? this.payments.lockPayment(manager, order.paymentId, true) : null;
  }

  /** A provider transaction together with its payment, both locked. */
  async lockTransaction(manager: EntityManager, provider: OnlineProvider, externalId: string): Promise<{ tx: OnlinePayment; payment: Payment } | null> {
    const repo = manager.getRepository(OnlinePayment);
    const found = await repo.findOne({ where: { provider, externalId }, select: { id: true, paymentId: true } });
    if (!found) return null;
    const payment = await this.payments.lockPayment(manager, found.paymentId, true);
    const tx = await repo.findOneOrFail({ where: { id: found.id }, lock: { mode: 'pessimistic_write' } });
    return { tx, payment };
  }

  async open(manager: EntityManager, input: NewOnlinePayment, meta: RequestMeta): Promise<OnlinePayment> {
    const { payment, ...values } = input;
    const repo = manager.getRepository(OnlinePayment);
    const { identifiers } = await repo.insert({ ...values, paymentId: payment.id, state: OnlineState.CREATED, createdAt: new Date() });
    const tx = await repo.findOneByOrFail({ id: (identifiers[0] as { id: string }).id });
    await this.log(manager, tx, payment, AuditAction.CREATE, 'started', meta);
    return tx;
  }

  /** Books the money. False (and nothing booked) when the payment can no longer take it. */
  async perform(manager: EntityManager, tx: OnlinePayment, payment: Payment, meta: RequestMeta): Promise<OnlineChange | null> {
    if (notPayable(payment) || payment.remainingAmount < tx.amount) return null;
    // Nothing was paid yet, so the method was only a plan: the receipt must not say "cash" for money paid online
    if (payment.paidAmount === 0 && payment.method !== PaymentMethod.CARD) {
      payment.method = PaymentMethod.CARD;
      await manager.getRepository(Payment).update(payment.id, { method: payment.method });
    }
    await this.payments.applyPayment(manager, payment, { amount: tx.amount, method: PaymentMethod.CARD, note: this.note(tx) }, null);
    tx.state = OnlineState.PERFORMED;
    tx.performedAt = new Date();
    await manager.getRepository(OnlinePayment).update(tx.id, { state: tx.state, performedAt: tx.performedAt });
    await this.log(manager, tx, payment, AuditAction.PAYMENT, 'paid', meta);
    return { paymentId: payment.id, status: payment.status, becamePaid: payment.status === PaymentStatus.PAID, tickets: [], refund: null };
  }

  /** Cancels a transaction whose money was never booked. */
  async cancel(manager: EntityManager, tx: OnlinePayment, payment: Payment, reason: number | null, meta: RequestMeta, userId: string | null = null): Promise<OnlineChange> {
    tx.state = OnlineState.CANCELLED;
    tx.cancelledAt = new Date();
    tx.reason = reason;
    await manager.getRepository(OnlinePayment).update(tx.id, { state: tx.state, cancelledAt: tx.cancelledAt, reason, releasedById: userId });
    await this.log(manager, tx, payment, AuditAction.CANCEL, 'cancelled', meta, userId);
    return { paymentId: payment.id, status: payment.status, becamePaid: false, tickets: [], refund: null };
  }

  /** The provider returned booked money. Null when the desk has already given it back. */
  async refund(manager: EntityManager, tx: OnlinePayment, payment: Payment, reason: number | null, meta: RequestMeta): Promise<OnlineChange | null> {
    if (payment.deletedAt || payment.status === PaymentStatus.CANCELLED || refundableAmount(payment) < tx.amount) return null;
    const note = `${this.note(tx)}: qaytarildi`;
    await this.payments.applyRefund(manager, payment, { amount: tx.amount, reason: note, method: PaymentMethod.CARD }, null);
    const tickets =
      payment.status === PaymentStatus.REFUNDED
        ? await this.queues.cancelTicketsOfPayment(manager, payment.id, [QueueStatus.WAITING, QueueStatus.SKIPPED], `Refund: ${note}`)
        : [];
    tx.state = OnlineState.REFUNDED;
    tx.cancelledAt = new Date();
    tx.reason = reason;
    await manager.getRepository(OnlinePayment).update(tx.id, { state: tx.state, cancelledAt: tx.cancelledAt, reason });
    await this.log(manager, tx, payment, AuditAction.REFUND, 'refunded', meta);
    return { paymentId: payment.id, status: payment.status, becamePaid: false, tickets, refund: { receiptNumber: payment.receiptNumber, amount: tx.amount, provider: tx.provider } };
  }

  /** Keeps the provider's fiscal receipt; a repeat replaces it (a first answer may carry an error). */
  async saveFiscal(manager: EntityManager, tx: OnlinePayment, payment: Payment, data: FiscalData, meta: RequestMeta): Promise<void> {
    await manager.getRepository(OnlineFiscalReceipt).upsert({ ...data, onlinePaymentId: tx.id, receivedAt: new Date() }, ['onlinePaymentId', 'type']);
    await this.audit.log(
      {
        userId: null,
        action: AuditAction.UPDATE,
        module: AUDIT_MODULES.PAYMENTS,
        entity: 'OnlinePayment',
        entityId: payment.id,
        newValue: { ...data, externalId: tx.externalId },
        description: `${PROVIDER_LABEL[tx.provider]} fiscal receipt (${data.type}) for ${payment.receiptNumber}`,
        meta,
      },
      manager,
    );
  }

  /** After the commit: boards, open payment pages, the patient's bot and the control chat. */
  announce(change: OnlineChange | null): void {
    if (!change) return;
    if (change.tickets.length) this.queues.emitUpdated(change.tickets);
    this.realtime.paymentUpdated({ id: change.paymentId, status: change.status });
    if (change.becamePaid) this.telegramBot.deliverPaid(change.paymentId);
    if (change.refund) {
      this.alerts.notify(
        'PAYMENT_REFUND',
        [
          { label: 'Chek', value: change.refund.receiptNumber },
          { label: 'Qaytarilgan summa', value: formatMoney(change.refund.amount) },
          { label: 'Sabab', value: `${PROVIDER_LABEL[change.refund.provider]} orqali qaytarildi` },
        ],
        null,
      );
    }
  }

  private note(tx: OnlinePayment): string {
    return `${PROVIDER_LABEL[tx.provider]}${tx.isTest ? ' (TEST)' : ''} ${tx.externalId}`;
  }

  private log(manager: EntityManager, tx: OnlinePayment, payment: Payment, action: AuditAction, what: string, meta: RequestMeta, userId: string | null = null): Promise<unknown> {
    return this.audit.log(
      {
        userId,
        action,
        module: AUDIT_MODULES.PAYMENTS,
        entity: 'OnlinePayment',
        entityId: payment.id,
        newValue: {
          provider: tx.provider,
          externalId: tx.externalId,
          amount: tx.amount,
          state: tx.state,
          reason: tx.reason ?? null,
          test: tx.isTest,
          paidAmount: payment.paidAmount,
          refundedAmount: payment.refundedAmount,
          status: payment.status,
        },
        description: `${PROVIDER_LABEL[tx.provider]} payment ${tx.amount} for ${payment.receiptNumber} ${what}`,
        meta,
      },
      manager,
    );
  }
}
