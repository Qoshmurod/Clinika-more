import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { RequestMeta } from '../../common/types/auth.types';
import { Payment } from '../payments/entities/payment.entity';
import { notPayable } from './domain/payable';
import { toTiyin } from './domain/pay-links';
import { clickSignature, sameSecret } from './domain/provider-auth';
import { OnlinePayment, OnlineProvider, OnlineState } from './entities/online-payment.entity';
import { OnlineConfig } from './online-config';
import { heldOnline } from './online-guard';
import { CANCEL_REASON, OnlineChange, OnlineLedgerService } from './online-ledger.service';

/** Error codes: https://docs.click.uz/en/?p=9 */
export const CLICK_ERROR = {
  OK: 0,
  BAD_SIGNATURE: -1,
  WRONG_AMOUNT: -2,
  UNKNOWN_ACTION: -3,
  ALREADY_PAID: -4,
  ORDER_NOT_FOUND: -5,
  TRANSACTION_NOT_FOUND: -6,
  UPDATE_FAILED: -7,
  BAD_REQUEST: -8,
  CANCELLED: -9,
} as const;

const NOTE: Record<number, string> = {
  0: 'Success',
  [-1]: 'SIGN CHECK FAILED!',
  [-2]: 'Incorrect parameter amount',
  [-3]: 'Action not found',
  [-4]: 'Already paid',
  [-5]: 'User does not exist',
  [-6]: 'Transaction does not exist',
  [-7]: 'Failed to update user',
  [-8]: 'Error in request from click',
  [-9]: 'Transaction cancelled',
};

const PREPARE = '0';
const COMPLETE = '1';
/** How long an unfinished Click payment keeps the desk from changing the payment. */
export const CLICK_HOLD_MS = 15 * 60_000;

interface ClickRequest {
  click_trans_id: string;
  service_id: string;
  merchant_trans_id: string;
  merchant_prepare_id: string;
  amount: string;
  action: string;
  error: string;
  sign_time: string;
  sign_string: string;
}
const FIELDS: (keyof ClickRequest)[] = ['click_trans_id', 'service_id', 'merchant_trans_id', 'merchant_prepare_id', 'amount', 'action', 'error', 'sign_time', 'sign_string'];

interface Reply {
  code: number;
  tx?: OnlinePayment;
  change?: OnlineChange;
}

/** Form fields as sent; a missing or non-scalar field becomes ''. */
const readRequest = (body: unknown): ClickRequest => {
  const source = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
  return Object.fromEntries(FIELDS.map((f) => [f, text(source[f])])) as unknown as ClickRequest;
};

/** Click SHOP-API (Prepare / Complete): https://docs.click.uz/en/click-api-request/ */
@Injectable()
export class ClickService {
  private readonly logger = new Logger(ClickService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: OnlineConfig,
    private readonly ledger: OnlineLedgerService,
  ) {}

  /** `expected` is the action the called address serves. */
  async handle(expected: 'prepare' | 'complete', body: unknown, meta: RequestMeta): Promise<object> {
    const r = readRequest(body);
    const answer = ({ code, tx }: Reply) => ({
      click_trans_id: /^\d{1,15}$/.test(r.click_trans_id) ? Number(r.click_trans_id) : r.click_trans_id,
      merchant_trans_id: r.merchant_trans_id,
      [expected === 'prepare' ? 'merchant_prepare_id' : 'merchant_confirm_id']: tx?.number ?? null,
      error: code,
      error_note: NOTE[code],
    });
    const refused = this.verify(expected, r);
    if (refused !== null) return answer({ code: refused });
    try {
      const reply = await this.ledger.inBranchOf(OnlineProvider.CLICK, { orderNo: r.merchant_trans_id, externalId: r.click_trans_id }, async () => {
        const done = await this.dataSource.transaction((m) => (expected === 'prepare' ? this.prepare(m, r, meta) : this.complete(m, r, meta)));
        this.ledger.announce(done.change ?? null);
        return done;
      });
      return answer(reply);
    } catch (err) {
      this.logger.error(`Click ${expected} failed`, err instanceof Error ? err.stack : String(err));
      return answer({ code: CLICK_ERROR.UPDATE_FAILED });
    }
  }

  private verify(expected: 'prepare' | 'complete', r: ClickRequest): number | null {
    const click = this.config.click;
    if (!click) return CLICK_ERROR.BAD_SIGNATURE;
    const { merchant_prepare_id, ...common } = r;
    const signed = clickSignature(r.action === COMPLETE ? { ...common, merchant_prepare_id } : common, click.secretKey);
    if (r.service_id !== click.serviceId || !sameSecret(signed, r.sign_string.toLowerCase())) return CLICK_ERROR.BAD_SIGNATURE;
    if (r.action !== (expected === 'prepare' ? PREPARE : COMPLETE)) return CLICK_ERROR.UNKNOWN_ACTION;
    if (!/^\d{1,19}$/.test(r.click_trans_id) || !/^\d+(\.\d+)?$/.test(r.amount) || !/^-?\d+$/.test(r.error || '0')) return CLICK_ERROR.BAD_REQUEST;
    return null;
  }

  private async prepare(manager: EntityManager, r: ClickRequest, meta: RequestMeta): Promise<Reply> {
    const payment = await this.ledger.lockByOrderNo(manager, r.merchant_trans_id);
    if (!payment) return { code: CLICK_ERROR.ORDER_NOT_FOUND };
    // Read under the payment lock, so two copies of one Prepare cannot both create it
    const known = await this.ledger.lockTransaction(manager, OnlineProvider.CLICK, r.click_trans_id);
    if (known) {
      if (known.payment.id !== payment.id) return { code: CLICK_ERROR.BAD_REQUEST };
      if (known.tx.state === OnlineState.PERFORMED) return { code: CLICK_ERROR.ALREADY_PAID, tx: known.tx };
      if (known.tx.state !== OnlineState.CREATED) return { code: CLICK_ERROR.CANCELLED, tx: known.tx };
      return { code: toTiyin(Number(r.amount)) === toTiyin(known.tx.amount) ? CLICK_ERROR.OK : CLICK_ERROR.WRONG_AMOUNT, tx: known.tx };
    }
    const refused = this.refusal(payment, r);
    if (refused !== null) return { code: refused };
    if (await heldOnline(manager, payment.id)) return { code: CLICK_ERROR.CANCELLED };
    const now = new Date();
    const tx = await this.ledger.open(
      manager,
      { provider: OnlineProvider.CLICK, externalId: r.click_trans_id, payment, amount: payment.remainingAmount, isTest: false, providerTime: now, heldUntil: new Date(now.getTime() + CLICK_HOLD_MS) },
      meta,
    );
    return { code: CLICK_ERROR.OK, tx, change: { paymentId: payment.id, status: payment.status, becamePaid: false, tickets: [], refund: null } };
  }

  private refusal(payment: Payment, r: ClickRequest): number | null {
    const reason = notPayable(payment);
    if (reason === 'PAID') return CLICK_ERROR.ALREADY_PAID;
    if (reason) return CLICK_ERROR.CANCELLED;
    return toTiyin(Number(r.amount)) === toTiyin(payment.remainingAmount) ? null : CLICK_ERROR.WRONG_AMOUNT;
  }

  private async complete(manager: EntityManager, r: ClickRequest, meta: RequestMeta): Promise<Reply> {
    const found = await this.ledger.lockTransaction(manager, OnlineProvider.CLICK, r.click_trans_id);
    if (!found || Number(r.merchant_prepare_id) !== found.tx.number) return { code: CLICK_ERROR.TRANSACTION_NOT_FOUND };
    const { tx, payment } = found;
    const order = await this.ledger.orderNoOf(manager, payment.id);
    if (order?.orderNo !== r.merchant_trans_id) return { code: CLICK_ERROR.ORDER_NOT_FOUND };
    if (tx.state === OnlineState.PERFORMED) return { code: CLICK_ERROR.ALREADY_PAID, tx };
    if (tx.state !== OnlineState.CREATED) return { code: CLICK_ERROR.CANCELLED, tx };
    // A negative error from Click: it could not take the money
    if (Number(r.error || '0') < 0) return { code: CLICK_ERROR.CANCELLED, tx, change: await this.ledger.cancel(manager, tx, payment, CANCEL_REASON.FAILED, meta) };
    if (toTiyin(Number(r.amount)) !== toTiyin(tx.amount)) return { code: CLICK_ERROR.WRONG_AMOUNT, tx };
    // After its hold ran out the payment may be reserved by another attempt or already paid at the desk
    const other = await heldOnline(manager, payment.id);
    const change = other && other.id !== tx.id ? null : await this.ledger.perform(manager, tx, payment, meta);
    if (change) return { code: CLICK_ERROR.OK, tx, change };
    return { code: CLICK_ERROR.CANCELLED, tx, change: await this.ledger.cancel(manager, tx, payment, CANCEL_REASON.FAILED, meta) };
  }
}
