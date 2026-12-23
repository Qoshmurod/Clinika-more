import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import * as QRCode from 'qrcode';
import { DataSource, In } from 'typeorm';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { Payment } from '../payments/entities/payment.entity';
import { notPayable, NotPayableReason } from './domain/payable';
import { clickLink, paymeLink } from './domain/pay-links';
import { OnlineFiscalReceipt } from './entities/online-fiscal-receipt.entity';
import { OnlinePayment, OnlineProvider, OnlineState } from './entities/online-payment.entity';
import { OnlineConfig } from './online-config';
import { OnlineFiscalService } from './online-fiscal.service';
import { heldOnline } from './online-guard';
import { CANCEL_REASON, OnlineLedgerService } from './online-ledger.service';

export type FiscalView = Pick<OnlineFiscalReceipt, 'type' | 'statusCode' | 'message' | 'receiptId' | 'terminalId' | 'fiscalSign' | 'url'>;

export interface OnlineView {
  /** Providers that are switched on. */
  providers: OnlineProvider[];
  /** Payme runs with its test key: no real money. */
  test: boolean;
  amount: number;
  /** null = the patient can pay online now. */
  blocked: NotPayableReason | 'PENDING' | null;
  transactions: (Pick<OnlinePayment, 'id' | 'provider' | 'externalId' | 'amount' | 'state' | 'isTest' | 'createdAt' | 'performedAt' | 'cancelledAt'> & { fiscal: FiscalView[] })[];
}

export interface OnlineLink {
  provider: OnlineProvider;
  url: string;
  /** PNG data URL of `url`. */
  qr: string;
}

const fiscalView = ({ type, statusCode, message, receiptId, terminalId, fiscalSign, url }: OnlineFiscalReceipt): FiscalView => ({ type, statusCode, message, receiptId, terminalId, fiscalSign, url });

/** Staff side of online payments: links with QR codes, the state of a payment's attempts, giving up on one. */
@Injectable()
export class OnlinePaymentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly config: OnlineConfig,
    private readonly ledger: OnlineLedgerService,
    private readonly fiscal: OnlineFiscalService,
  ) {}

  async view(paymentId: string): Promise<OnlineView> {
    const payment = await this.load(paymentId);
    const manager = this.dataSource.manager;
    const rows = await manager.getRepository(OnlinePayment).find({ where: { paymentId }, order: { createdAt: 'DESC' } });
    const receipts = rows.length ? await manager.getRepository(OnlineFiscalReceipt).find({ where: { onlinePaymentId: In(rows.map((r) => r.id)) }, order: { receivedAt: 'ASC' } }) : [];
    return {
      providers: this.config.providers,
      test: !!this.config.payme?.testMode,
      amount: payment.remainingAmount,
      blocked: notPayable(payment) ?? ((await heldOnline(manager, paymentId)) ? 'PENDING' : null),
      transactions: rows.map(({ id, provider, externalId, amount, state, isTest, createdAt, performedAt, cancelledAt }) => ({ id, provider, externalId, amount, state, isTest, createdAt, performedAt, cancelledAt, fiscal: receipts.filter((r) => r.onlinePaymentId === id).map(fiscalView) })),
    };
  }

  async links(paymentId: string): Promise<OnlineLink[]> {
    const { payme, click } = this.config;
    if (!payme && !click) throw new ConflictException({ code: 'ONLINE_PAYMENTS_OFF', message: 'No online payment provider is configured' });
    const { blocked, amount } = await this.view(paymentId);
    if (blocked) throw new ConflictException({ code: 'ONLINE_NOT_PAYABLE', message: 'This payment cannot be paid online now', details: { reason: blocked } });
    if (payme?.fiscal) {
      const missing = await this.fiscal.missing(this.dataSource.manager, paymentId);
      if (missing.length) throw new ConflictException({ code: 'ONLINE_FISCAL_CODES_MISSING', message: `No fiscal codes: ${missing.join(', ')}`, details: { services: missing } });
    }
    const orderNo = await this.ledger.orderNo(paymentId);
    const links = [
      ...(payme ? [{ provider: OnlineProvider.PAYME, url: paymeLink({ merchantId: payme.merchantId, orderNo, amount, test: payme.testMode }) }] : []),
      ...(click ? [{ provider: OnlineProvider.CLICK, url: clickLink({ merchantId: click.merchantId, serviceId: click.serviceId, orderNo, amount }) }] : []),
    ];
    return Promise.all(links.map(async (l) => ({ ...l, qr: await QRCode.toDataURL(l.url, { errorCorrectionLevel: 'M', margin: 1, width: 320 }) })));
  }

  /**
   * The patient gave up: frees the payment for the desk. If the provider still tries to finish this attempt, it is
   * refused and the provider returns the money to the payer.
   */
  async release(paymentId: string, onlineId: string, user: AuthUser, meta: RequestMeta): Promise<OnlineView> {
    const row = await this.dataSource.getRepository(OnlinePayment).findOne({ where: { id: onlineId, paymentId } });
    if (!row) throw new NotFoundException('Online payment not found');
    const change = await this.dataSource.transaction(async (manager) => {
      const { tx, payment } = (await this.ledger.lockTransaction(manager, row.provider, row.externalId))!;
      if (tx.state !== OnlineState.CREATED) throw new ConflictException({ code: 'ONLINE_ALREADY_FINISHED', message: 'This online payment is already finished' });
      return this.ledger.cancel(manager, tx, payment, CANCEL_REASON.FAILED, meta, user.id);
    });
    this.ledger.announce(change);
    return this.view(paymentId);
  }

  private async load(id: string): Promise<Payment> {
    const payment = await this.dataSource.getRepository(Payment).findOne({ where: { id } });
    if (!payment) throw new NotFoundException('Payment not found');
    return payment;
  }
}
