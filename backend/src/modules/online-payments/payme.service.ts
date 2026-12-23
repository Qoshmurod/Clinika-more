import { Injectable, Logger } from '@nestjs/common';
import { Between, DataSource, EntityManager } from 'typeorm';
import { RequestMeta } from '../../common/types/auth.types';
import { Payment } from '../payments/entities/payment.entity';
import { NotPayableReason, notPayable } from './domain/payable';
import { readFiscalData } from './domain/fiscal';
import { toTiyin } from './domain/pay-links';
import { isPaymeAuthorized } from './domain/provider-auth';
import { OnlinePayment, OnlinePaymentOrder, OnlineProvider, OnlineState } from './entities/online-payment.entity';
import { OnlineConfig } from './online-config';
import { heldOnline } from './online-guard';
import { OnlineFiscalService } from './online-fiscal.service';
import { CANCEL_REASON, OnlineChange, OnlineLedgerService } from './online-ledger.service';

/** Error codes: https://developer.help.paycom.uz/metody-merchant-api/oshibki-errors/ */
export const PAYME_ERROR = {
  SYSTEM: -32400,
  UNAUTHORIZED: -32504,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  WRONG_AMOUNT: -31001,
  TRANSACTION_NOT_FOUND: -31003,
  CANNOT_CANCEL: -31007,
  CANNOT_PERFORM: -31008,
  ORDER_NOT_FOUND: -31050,
  ORDER_NOT_PAYABLE: -31051,
  ORDER_BUSY: -31052,
  ORDER_NO_FISCAL_CODES: -31053,
  /** SetFiscalData: https://developer.help.paycom.uz/metody-merchant-api/setfiscaldata/ */
  RECEIPT_NOT_FOUND: -32001,
  INVALID_PARAMS: -32602,
} as const;

/** Payme cancels a transaction this long after it was created (CreateTransaction page: 12 hours). */
export const PAYME_TIMEOUT_MS = 43_200_000;

interface Localized {
  uz: string;
  ru: string;
  en: string;
}
interface RpcError {
  code: number;
  /** SetFiscalData alone documents a plain string. */
  message: Localized | string;
  data?: string;
}
type Outcome = { result: object } | { error: RpcError };
export type RpcResponse = { jsonrpc: '2.0'; id: unknown } & Outcome;

const MESSAGE = {
  system: { uz: 'Tizim xatosi, keyinroq urinib ko‘ring', ru: 'Системная ошибка, попробуйте позже', en: 'System error, try again later' },
  unauthorized: { uz: 'Ruxsat yo‘q', ru: 'Недостаточно привилегий', en: 'Insufficient privileges' },
  badRequest: { uz: 'So‘rov noto‘g‘ri', ru: 'Неверный запрос', en: 'Invalid request' },
  method: { uz: 'Metod topilmadi', ru: 'Метод не найден', en: 'Method not found' },
  amount: { uz: 'Summa noto‘g‘ri', ru: 'Неверная сумма', en: 'Wrong amount' },
  transaction: { uz: 'Tranzaksiya topilmadi', ru: 'Транзакция не найдена', en: 'Transaction not found' },
  cannotCancel: { uz: 'Pul klinikada qaytarilgan, bekor qilib bo‘lmaydi', ru: 'Деньги уже возвращены клиникой, отмена невозможна', en: 'The clinic has already returned the money' },
  cannotPerform: { uz: 'Amalni bajarib bo‘lmaydi', ru: 'Невозможно выполнить операцию', en: 'The operation cannot be performed' },
  order: { uz: 'To‘lov raqami topilmadi', ru: 'Номер оплаты не найден', en: 'Order not found' },
  busy: { uz: 'Bu to‘lov hozir amalga oshirilmoqda', ru: 'Этот заказ сейчас оплачивается', en: 'This order is being paid' },
  noCodes: { uz: 'Bu xizmat uchun onlayn to‘lov hali sozlanmagan', ru: 'Онлайн-оплата этой услуги ещё не настроена', en: 'Online payment is not set up for this service yet' },
  PAID: { uz: 'To‘lov allaqachon to‘langan', ru: 'Заказ уже оплачен', en: 'The order is already paid' },
  CLOSED: { uz: 'To‘lov bekor qilingan', ru: 'Заказ отменён', en: 'The order is cancelled' },
  CONTRACT: { uz: 'Bu to‘lov shartnoma orqali to‘lanadi', ru: 'Этот заказ оплачивается по договору', en: 'This order is paid by a contract' },
} satisfies Record<string, Localized> & Record<NotPayableReason, Localized>;

const fail = (code: number, message: Localized | string, data?: string): { error: RpcError } => ({ error: { code, message, ...(data ? { data } : {}) } });
const ORDER_FIELD = 'order_id';
const ID_FORMAT = /^[\w-]{1,64}$/;
/** Largest value a JS Date can hold. */
const MAX_TIME = 8.64e15;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const orderNoOf = (params: Record<string, unknown>): string | null => {
  const value = isObject(params.account) ? params.account[ORDER_FIELD] : undefined;
  return typeof value === 'string' || typeof value === 'number' ? String(value) : null;
};
const isTime = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_TIME;
const ms = (d: Date | null): number => d?.getTime() ?? 0;

/** Payme Business Merchant API (JSON-RPC): https://developer.help.paycom.uz/protokol-merchant-api/ */
@Injectable()
export class PaymeService {
  private readonly logger = new Logger(PaymeService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: OnlineConfig,
    private readonly ledger: OnlineLedgerService,
    private readonly fiscal: OnlineFiscalService,
  ) {}

  /** Always answers: Payme treats anything but HTTP 200 as a system error. */
  async handle(authorization: string | undefined, body: unknown, meta: RequestMeta): Promise<RpcResponse> {
    const id = isObject(body) ? (body.id ?? null) : null;
    const reply = (outcome: Outcome): RpcResponse => ({ jsonrpc: '2.0', id, ...outcome });
    if (!this.config.payme || !isPaymeAuthorized(authorization, this.config.payme.activeKey)) return reply(fail(PAYME_ERROR.UNAUTHORIZED, MESSAGE.unauthorized));
    if (!isObject(body) || typeof body.method !== 'string' || !isObject(body.params)) return reply(fail(PAYME_ERROR.INVALID_REQUEST, MESSAGE.badRequest));
    try {
      const { method, params } = body;
      return reply(await this.ledger.inBranchOf(OnlineProvider.PAYME, { orderNo: orderNoOf(params) ?? undefined, externalId: typeof params.id === 'string' ? params.id : undefined }, () => this.dispatch(method, params as Record<string, unknown>, meta)));
    } catch (err) {
      this.logger.error(`Payme ${body.method} failed`, err instanceof Error ? err.stack : String(err));
      return reply(fail(PAYME_ERROR.SYSTEM, MESSAGE.system));
    }
  }

  private async dispatch(method: string, params: Record<string, unknown>, meta: RequestMeta): Promise<Outcome> {
    switch (method) {
      case 'CheckPerformTransaction':
        return this.dataSource.transaction((m) => this.checkPerform(m, params));
      case 'CreateTransaction':
        return this.create(params, meta);
      case 'PerformTransaction':
        return this.perform(params, meta);
      case 'CancelTransaction':
        return this.cancel(params, meta);
      case 'CheckTransaction':
        return this.check(params);
      case 'GetStatement':
        return this.statement(params);
      case 'SetFiscalData':
        return this.setFiscalData(params, meta);
      default:
        return fail(PAYME_ERROR.METHOD_NOT_FOUND, MESSAGE.method, method.slice(0, 64));
    }
  }

  /** The order exists, can be paid and the amount is exactly what is left. */
  private async findOrder(manager: EntityManager, params: Record<string, unknown>): Promise<{ payment: Payment } | { error: RpcError }> {
    const orderNo = orderNoOf(params);
    const payment = orderNo ? await this.ledger.lockByOrderNo(manager, orderNo) : null;
    if (!payment) return fail(PAYME_ERROR.ORDER_NOT_FOUND, MESSAGE.order, ORDER_FIELD);
    const reason = notPayable(payment);
    if (reason) return fail(PAYME_ERROR.ORDER_NOT_PAYABLE, MESSAGE[reason], ORDER_FIELD);
    if (params.amount !== toTiyin(payment.remainingAmount)) return fail(PAYME_ERROR.WRONG_AMOUNT, MESSAGE.amount);
    return { payment };
  }

  private async checkPerform(manager: EntityManager, params: Record<string, unknown>): Promise<Outcome> {
    const order = await this.findOrder(manager, params);
    if ('error' in order) return order;
    if (await heldOnline(manager, order.payment.id)) return fail(PAYME_ERROR.ORDER_BUSY, MESSAGE.busy, ORDER_FIELD);
    if (!this.config.payme!.fiscal) return { result: { allow: true } };
    const fiscal = await this.fiscal.paymeDetail(manager, order.payment.id, order.payment.remainingAmount);
    if ('missing' in fiscal) return fail(PAYME_ERROR.ORDER_NO_FISCAL_CODES, MESSAGE.noCodes, ORDER_FIELD);
    return { result: { allow: true, detail: fiscal.detail } };
  }

  private create(params: Record<string, unknown>, meta: RequestMeta): Promise<Outcome> {
    const { id, time } = params;
    if (typeof id !== 'string' || !ID_FORMAT.test(id) || !isTime(time)) return Promise.resolve(fail(PAYME_ERROR.INVALID_REQUEST, MESSAGE.badRequest));
    return this.committed(async (manager) => {
      const known = await this.ledger.lockTransaction(manager, OnlineProvider.PAYME, id);
      if (known) return this.repeatCreate(manager, known.tx, known.payment, meta);
      const order = await this.findOrder(manager, params);
      if ('error' in order) return { outcome: order };
      // A retry sent in parallel may have created it while this call waited for the payment lock
      const parallel = await this.ledger.lockTransaction(manager, OnlineProvider.PAYME, id);
      if (parallel) return this.repeatCreate(manager, parallel.tx, parallel.payment, meta);
      const heldUntil = new Date(time + PAYME_TIMEOUT_MS);
      if (heldUntil <= new Date() || (await heldOnline(manager, order.payment.id))) return { outcome: fail(PAYME_ERROR.CANNOT_PERFORM, MESSAGE.busy) };
      const tx = await this.ledger.open(
        manager,
        {
          provider: OnlineProvider.PAYME,
          externalId: id,
          payment: order.payment,
          amount: order.payment.remainingAmount,
          isTest: this.config.payme!.testMode,
          providerTime: new Date(time),
          heldUntil,
        },
        meta,
      );
      return { outcome: { result: createdView(tx) }, change: { paymentId: order.payment.id, status: order.payment.status, becamePaid: false, tickets: [], refund: null } };
    });
  }

  private async repeatCreate(manager: EntityManager, tx: OnlinePayment, payment: Payment, meta: RequestMeta): Promise<{ outcome: Outcome; change?: OnlineChange }> {
    if (tx.state !== OnlineState.CREATED) return { outcome: fail(PAYME_ERROR.CANNOT_PERFORM, MESSAGE.cannotPerform) };
    if (tx.heldUntil > new Date()) return { outcome: { result: createdView(tx) } };
    return { outcome: fail(PAYME_ERROR.CANNOT_PERFORM, MESSAGE.cannotPerform), change: await this.ledger.cancel(manager, tx, payment, CANCEL_REASON.TIMEOUT, meta) };
  }

  private perform(params: Record<string, unknown>, meta: RequestMeta): Promise<Outcome> {
    return this.withTransaction(params, async (manager, tx, payment) => {
      const done = () => ({ transaction: String(tx.number), perform_time: ms(tx.performedAt), state: tx.state });
      if (tx.state === OnlineState.PERFORMED) return { outcome: { result: done() } };
      if (tx.state !== OnlineState.CREATED) return { outcome: fail(PAYME_ERROR.CANNOT_PERFORM, MESSAGE.cannotPerform) };
      const timedOut = tx.heldUntil <= new Date();
      const change = timedOut ? null : await this.ledger.perform(manager, tx, payment, meta);
      if (change) return { outcome: { result: done() }, change };
      const cancelled = await this.ledger.cancel(manager, tx, payment, timedOut ? CANCEL_REASON.TIMEOUT : CANCEL_REASON.FAILED, meta);
      return { outcome: fail(PAYME_ERROR.CANNOT_PERFORM, MESSAGE.cannotPerform), change: cancelled };
    });
  }

  private cancel(params: Record<string, unknown>, meta: RequestMeta): Promise<Outcome> {
    const reason = Number.isInteger(params.reason) && Math.abs(params.reason as number) < 1000 ? (params.reason as number) : null;
    return this.withTransaction(params, async (manager, tx, payment) => {
      const done = () => ({ transaction: String(tx.number), cancel_time: ms(tx.cancelledAt), state: tx.state });
      if (tx.state === OnlineState.CREATED) {
        const change = await this.ledger.cancel(manager, tx, payment, reason, meta);
        return { outcome: { result: done() }, change };
      }
      if (tx.state === OnlineState.PERFORMED) {
        const change = await this.ledger.refund(manager, tx, payment, reason, meta);
        if (!change) return { outcome: fail(PAYME_ERROR.CANNOT_CANCEL, MESSAGE.cannotCancel) };
        return { outcome: { result: done() }, change };
      }
      return { outcome: { result: done() } };
    });
  }

  private async check(params: Record<string, unknown>): Promise<Outcome> {
    const tx = typeof params.id === 'string' ? await this.dataSource.getRepository(OnlinePayment).findOne({ where: { provider: OnlineProvider.PAYME, externalId: params.id } }) : null;
    return tx ? { result: stateView(tx) } : fail(PAYME_ERROR.TRANSACTION_NOT_FOUND, MESSAGE.transaction);
  }

  private async statement(params: Record<string, unknown>): Promise<Outcome> {
    if (!isTime(params.from) || !isTime(params.to)) return fail(PAYME_ERROR.INVALID_REQUEST, MESSAGE.badRequest);
    const rows = await this.dataSource
      .getRepository(OnlinePayment)
      .createQueryBuilder('o')
      .innerJoin(OnlinePaymentOrder, 'ord', 'ord.paymentId = o.paymentId')
      .addSelect('ord.orderNo', 'order_no')
      .where({ provider: OnlineProvider.PAYME, providerTime: Between(new Date(params.from), new Date(params.to)) })
      .orderBy('o.providerTime', 'ASC')
      .addOrderBy('o.number', 'ASC')
      .getRawAndEntities<{ order_no: string }>();
    return {
      result: {
        transactions: rows.entities.map((tx, i) => ({
          id: tx.externalId,
          time: ms(tx.providerTime),
          amount: toTiyin(tx.amount),
          account: { [ORDER_FIELD]: rows.raw[i].order_no },
          ...stateView(tx),
          receivers: null,
        })),
      },
    };
  }

  /** The receipt Payme issued for a sale or a return. Payme repeats the call until it gets `success`. */
  private async setFiscalData(params: Record<string, unknown>, meta: RequestMeta): Promise<Outcome> {
    const data = readFiscalData(params);
    if ('bad' in data) return fail(PAYME_ERROR.INVALID_PARAMS, data.bad);
    const id = params.id;
    return this.committed(async (manager) => {
      const found = typeof id === 'string' ? await this.ledger.lockTransaction(manager, OnlineProvider.PAYME, id) : null;
      if (!found) return { outcome: fail(PAYME_ERROR.RECEIPT_NOT_FOUND, MESSAGE.transaction.ru) };
      await this.ledger.saveFiscal(manager, found.tx, found.payment, data, meta);
      return { outcome: { result: { success: true } }, change: { paymentId: found.payment.id, status: found.payment.status, becamePaid: false, tickets: [], refund: null } };
    });
  }

  private withTransaction(
    params: Record<string, unknown>,
    work: (manager: EntityManager, tx: OnlinePayment, payment: Payment) => Promise<{ outcome: Outcome; change?: OnlineChange }>,
  ): Promise<Outcome> {
    return this.committed(async (manager) => {
      const found = typeof params.id === 'string' ? await this.ledger.lockTransaction(manager, OnlineProvider.PAYME, params.id) : null;
      return found ? work(manager, found.tx, found.payment) : { outcome: fail(PAYME_ERROR.TRANSACTION_NOT_FOUND, MESSAGE.transaction) };
    });
  }

  /** Commits first, announces after. A refusal is a normal outcome: what it recorded (a timeout) stays recorded. */
  private async committed(work: (manager: EntityManager) => Promise<{ outcome: Outcome; change?: OnlineChange }>): Promise<Outcome> {
    const { outcome, change } = await this.dataSource.transaction(work);
    this.ledger.announce(change ?? null);
    return outcome;
  }
}

const createdView = (tx: OnlinePayment) => ({ create_time: ms(tx.createdAt), transaction: String(tx.number), state: tx.state, receivers: null });

const stateView = (tx: OnlinePayment) => ({
  create_time: ms(tx.createdAt),
  perform_time: ms(tx.performedAt),
  cancel_time: ms(tx.cancelledAt),
  transaction: String(tx.number),
  state: tx.state,
  reason: tx.reason,
});
