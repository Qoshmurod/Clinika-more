import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as QRCode from 'qrcode';
import { DataSource, EntityManager, In, SelectQueryBuilder } from 'typeorm';
import { SEQUENCES } from '../../common/constants/app.constants';
import { AuditAction, PaymentMethod, PaymentStatus, PaymentTransactionType, QueueStatus } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike, resolveSort } from '../../common/dto/pagination-query.dto';
import { Lang } from '../../common/i18n/i18n.types';
import { translator } from '../../common/i18n/i18n.util';
import { createPdf, PDF_FONTS, pdfToBuffer } from '../../common/pdf/pdf.util';
import { receiptValidUntil } from './receipt-validity';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { PaymentScope } from '../../common/permissions/payment-scope';
import { formatMoney, roundMoney, sumMoney } from '../../common/utils/money.util';
import { fullName, shortDoctorName } from '../../common/utils/person.util';
import { dateInTz, dayRangeToUtc, formatDateTime } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { DayCloseService } from '../day-close/day-close.service';
import { OrganizationContractsService } from '../organization-contracts/organization-contracts.service';
import { QueueTicket } from '../queues/entities/queue-ticket.entity';
import { ServicePackagesService } from '../service-packages/service-packages.service';
import { lineAmount, ResolvedItem, saveItemSnapshots, ticketGroupsByDoctor, validateCheckoutItems } from '../registrations/checkout-validation';
import { presentTicket, ticketQuery } from '../queues/queue.presenter';
import { QueuesService } from '../queues/queues.service';
import { RealtimeService } from '../realtime/realtime.service';
import { SettingsService } from '../settings/settings.service';
import { TelegramBotService } from '../telegram-bot/telegram-bot.service';
import { Visit } from '../visits/entities/visit.entity';
import { assertNoOnlineMoney, assertNotHeldOnline, fiscalReceiptUrls, paymeMoney } from '../online-payments/online-guard';
import { checkEditable, checkTicketsChangeable, EditBlockReason } from './domain/payment-edit-rules';
import { scopePaymentView } from './domain/payment-scope-view';
import { computePaymentState, FINAL_PAYMENT_STATUSES, refundableAmount } from './domain/payment-status';
import { AddPaymentDto, EditPaymentDto, PaymentQueryDto } from './dto/payment.dto';
import { PaymentItem } from './entities/payment-item.entity';
import { PaymentTransaction } from './entities/payment-transaction.entity';
import { Payment } from './entities/payment.entity';
import { METHOD_LABELS_UZ } from './payment-method-labels';
import { Receipt } from './receipt.types';
import { ControlAlertFact, ControlAlertKind, ControlAlertsService } from '../control-alerts/control-alerts.service';

const SORTS = { createdAt: 'pay.createdAt', totalAmount: 'pay.totalAmount', paidAmount: 'pay.paidAmount' };
const PATIENT_FIELDS = ['p.id', 'p.patientCode', 'p.firstName', 'p.lastName', 'p.middleName', 'p.phone', 'p.birthDate', 'p.gender'];

export { METHOD_LABELS_UZ };

const EDIT_BLOCK_MESSAGES: Record<EditBlockReason, string> = {
  DELETED: 'The payment was deleted',
  CANCELLED: 'A cancelled payment cannot be edited',
  CONTRACT_PAYMENT: 'This payment belongs to a patient contract',
  REFUNDED: 'A refunded payment cannot be edited',
  LATER_MOVEMENTS: 'The payment has money movements on a later day',
  MULTIPLE_MOVEMENTS: 'Method / amount can change only while the payment has a single payment movement',
};

const itemView = (i: Pick<PaymentItem, 'serviceId' | 'doctorId' | 'serviceName' | 'price'>) => ({
  serviceId: i.serviceId,
  doctorId: i.doctorId,
  serviceName: i.serviceName,
  price: i.price,
});
const txView = (t: PaymentTransaction) => ({ id: t.id, type: t.type, method: t.method, amount: t.amount, createdAt: t.createdAt });

/** Same (service, doctor) multiset → the services did not change. */
const sameLines = (next: { serviceId: string; doctorId: string; measure?: number | null }[], current: Pick<PaymentItem, 'serviceId' | 'doctorId' | 'measure'>[]): boolean => {
  const key = (l: { serviceId: string; doctorId: string | null; measure?: number | null }) => `${l.serviceId}:${l.doctorId ?? ''}:${l.measure ?? ''}`;
  const a = next.map(key).sort();
  const b = current.map(key).sort();
  return a.length === b.length && a.every((k, i) => k === b[i]);
};

/** 80 mm thermal paper width in PDF points. */
const RECEIPT_WIDTH = 226.77;
const RECEIPT_MARGIN = 10;
const RECEIPT_SEQ_PAD = 4;

export interface ApplyPaymentInput {
  amount: number;
  method: PaymentMethod;
  note?: string | null;
}

export interface ApplyRefundInput {
  amount: number;
  reason: string;
  /** How the money goes back; defaults to the payment's method. */
  method?: PaymentMethod;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly queues: QueuesService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
    private readonly dayClose: DayCloseService,
    private readonly packages: ServicePackagesService,
    private readonly orgContracts: OrganizationContractsService,
    private readonly telegramBot: TelegramBotService,
    private readonly alerts: ControlAlertsService,
  ) {}

  /** Instant control alert about a payment (after commit); the patient code is looked up here. */
  private async alertPayment(kind: Extract<ControlAlertKind, `PAYMENT_${string}`>, p: Pick<Payment, 'receiptNumber' | 'patientId'>, facts: ControlAlertFact[], user: AuthUser): Promise<void> {
    const [row] = await this.dataSource.query<{ code: string }[]>(`SELECT patient_code AS code FROM patients WHERE id = $1`, [p.patientId]);
    this.alerts.notify(kind, [{ label: 'Chek', value: p.receiptNumber }, { label: 'Bemor', value: row?.code }, ...facts], user);
  }

  /** Applies list filters shared by /payments, /reports/payments and exports. */
  async applyFilters(qb: SelectQueryBuilder<Payment>, query: PaymentQueryDto, scope: PaymentScope = null): Promise<SelectQueryBuilder<Payment>> {
    const tz = await this.settings.getTimezone();
    if (scope) {
      qb.andWhere('EXISTS (SELECT 1 FROM payment_items sci WHERE sci.payment_id = pay.id AND sci.department_id = ANY(:scopeDeps))', {
        scopeDeps: scope,
      });
    }
    if (query.status?.length) qb.andWhere('pay.status IN (:...status)', { status: query.status });
    if (query.method?.length) qb.andWhere('pay.method IN (:...method)', { method: query.method });
    if (query.patientId) qb.andWhere('pay.patientId = :patientId', { patientId: query.patientId });
    if (query.contractId) qb.andWhere('pay.contractId = :contractId', { contractId: query.contractId });
    const itemFilters: string[] = [];
    if (query.doctorId) itemFilters.push('fi.doctor_id = :doctorId');
    if (query.serviceId) itemFilters.push('fi.service_id = :serviceId');
    if (query.departmentId) itemFilters.push('fi.department_id = :departmentId');
    if (itemFilters.length) {
      qb.andWhere(`EXISTS (SELECT 1 FROM payment_items fi WHERE fi.payment_id = pay.id AND ${itemFilters.join(' AND ')})`, {
        doctorId: query.doctorId,
        serviceId: query.serviceId,
        departmentId: query.departmentId,
      });
    }
    const range = dayRangeToUtc(tz, query.dateFrom, query.dateTo);
    if (range.from) qb.andWhere('pay.createdAt >= :from', { from: range.from });
    if (range.to) qb.andWhere('pay.createdAt < :to', { to: range.to });
    if (query.search) {
      qb.andWhere(
        "(pay.receiptNumber ILIKE :s ESCAPE '\\' OR p.firstName ILIKE :s ESCAPE '\\' OR p.lastName ILIKE :s ESCAPE '\\' OR p.phone ILIKE :s ESCAPE '\\' OR p.patientCode ILIKE :s ESCAPE '\\')",
        { s: `%${escapeLike(query.search)}%` },
      );
    }
    return qb;
  }

  listQuery(manager: EntityManager = this.dataSource.manager): SelectQueryBuilder<Payment> {
    return manager
      .getRepository(Payment)
      .createQueryBuilder('pay')
      .leftJoin('pay.patient', 'p')
      .addSelect(PATIENT_FIELDS)
      .leftJoinAndSelect('pay.items', 'i')
      .leftJoinAndSelect('pay.contract', 'c')
      .leftJoin('pay.patientContract', 'pcon')
      .addSelect(['pcon.id', 'pcon.contractNumber'])
      .leftJoin('pay.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName']);
  }

  async findAll(query: PaymentQueryDto, scope: PaymentScope = null): Promise<Paginated<Payment>> {
    const idsQb = this.dataSource.getRepository(Payment).createQueryBuilder('pay').leftJoin('pay.patient', 'p').select('pay.id', 'id');
    await this.applyFilters(idsQb, query, scope);
    idsQb.orderBy(resolveSort(query.sortBy, SORTS), query.sortOrder).addOrderBy('pay.id');
    const total = await idsQb.getCount();
    const ids = (await idsQb.offset(query.skip).limit(query.limit).getRawMany<{ id: string }>()).map((r) => r.id);
    if (!ids.length) return paginated([], total, query.page, query.limit);
    const rows = await this.listQuery().where('pay.id IN (:...ids)', { ids }).getMany();
    const byId = new Map(rows.map((r) => [r.id, r]));
    return paginated(
      ids.map((id) => byId.get(id)).filter((r): r is Payment => Boolean(r)).map((r) => scopePaymentView(r, scope)),
      total,
      query.page,
      query.limit,
    );
  }

  async findOne(id: string, manager: EntityManager = this.dataSource.manager, scope: PaymentScope = null): Promise<Payment> {
    const payment = await this.listQuery(manager)
      .leftJoinAndSelect('i.service', 'svc')
      .leftJoinAndSelect('i.doctor', 'idoc')
      .leftJoin('idoc.user', 'idu')
      .addSelect(['idu.id', 'idu.firstName', 'idu.lastName', 'idu.middleName'])
      .leftJoin('pay.editedBy', 'eb')
      .addSelect(['eb.id', 'eb.firstName', 'eb.lastName'])
      .leftJoinAndSelect('pay.transactions', 'tx')
      .leftJoin('tx.createdBy', 'txu')
      .addSelect(['txu.id', 'txu.firstName', 'txu.lastName'])
      .where('pay.id = :id', { id })
      .orderBy('tx.createdAt', 'ASC')
      .getOne();
    if (!payment) throw new NotFoundException('Payment not found');
    const tickets = await ticketQuery(manager).where('t.paymentId = :id', { id }).orderBy('t.createdAt', 'ASC').getMany();
    payment.queueTickets = tickets.map(presentTicket);
    // Ruling R4: the UI disables edit / delete / cancel up front — the same days `assertOpen` checks (spec §4.5)
    const tz = await this.settings.getTimezone();
    payment.dayClosed = await this.dayClose.anyClosed(manager, payment.branchId, [
      dateInTz(tz, payment.createdAt),
      ...(payment.transactions ?? []).map((t) => dateInTz(tz, t.createdAt)),
    ]);
    if (scope && !(payment.items ?? []).some((i) => scope.includes(i.departmentId))) throw new NotFoundException('Payment not found');
    return scopePaymentView(payment, scope);
  }

  /** Next receipt number `R-YYYYMMDD-NNNN` (global sequence; the date part is the clinic's local day). */
  /** `day` (YYYY-MM-DD) numbers a backdated payment by its own day; default today. */
  async nextReceiptNumber(manager: EntityManager, tz: string, day: string = dateInTz(tz)): Promise<string> {
    const rows: { seq: string }[] = await manager.query(`SELECT nextval('${SEQUENCES.RECEIPT_NUMBER}') AS seq`);
    const compact = day.replace(/-/g, '');
    return `R-${compact}-${String(rows[0].seq).padStart(RECEIPT_SEQ_PAD, '0')}`;
  }

  /** Adds a PAYMENT transaction to a locked payment and recomputes its state. The caller owns the transaction and audit. */
  async applyPayment(manager: EntityManager, payment: Payment, input: ApplyPaymentInput, userId: string | null): Promise<Payment> {
    const amount = roundMoney(input.amount);
    if (FINAL_PAYMENT_STATUSES.includes(payment.status)) throw new ConflictException(`Payment is ${payment.status}`);
    if (payment.remainingAmount <= 0) throw new ConflictException('Payment is already fully paid');
    if (amount > payment.remainingAmount) {
      throw new BadRequestException(`Amount exceeds remaining balance (${payment.remainingAmount})`);
    }
    payment.paidAmount = roundMoney(payment.paidAmount + amount);
    Object.assign(payment, computePaymentState(payment));
    await manager.getRepository(Payment).update(payment.id, {
      paidAmount: payment.paidAmount,
      remainingAmount: payment.remainingAmount,
      status: payment.status,
    });
    await manager.getRepository(PaymentTransaction).insert({
      paymentId: payment.id,
      type: PaymentTransactionType.PAYMENT,
      method: input.method,
      amount,
      note: input.note ?? null,
      createdById: userId,
    });
    return payment;
  }

  /** Adds a REFUND transaction to a locked payment and recomputes its state. The caller owns the transaction and audit. */
  async applyRefund(manager: EntityManager, payment: Payment, input: ApplyRefundInput, userId: string | null): Promise<Payment> {
    if (payment.status === PaymentStatus.CANCELLED) throw new ConflictException('Payment is cancelled');
    const refundable = refundableAmount(payment);
    if (refundable <= 0) throw new ConflictException('Nothing to refund');
    const amount = roundMoney(input.amount);
    if (amount > refundable) throw new BadRequestException(`Refund exceeds refundable amount (${refundable})`);
    payment.refundedAmount = roundMoney(payment.refundedAmount + amount);
    Object.assign(payment, computePaymentState(payment));
    await manager.getRepository(Payment).update(payment.id, {
      refundedAmount: payment.refundedAmount,
      remainingAmount: payment.remainingAmount,
      status: payment.status,
    });
    await manager.getRepository(PaymentTransaction).insert({
      paymentId: payment.id,
      type: PaymentTransactionType.REFUND,
      method: input.method ?? payment.method,
      amount,
      note: input.reason,
      createdById: userId,
    });
    return payment;
  }

  async addPayment(id: string, dto: AddPaymentDto, user: AuthUser, meta: RequestMeta): Promise<Payment> {
    const amount = roundMoney(dto.amount);
    const status = await this.dataSource.transaction(async (manager) => {
      const payment = await this.lockPayment(manager, id);
      this.assertNotContractPayment(payment);
      await assertNotHeldOnline(manager, id);
      const before = { paidAmount: payment.paidAmount, status: payment.status };
      await this.applyPayment(manager, payment, dto, user.id);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.PAYMENT,
          module: AUDIT_MODULES.PAYMENTS,
          entity: 'Payment',
          entityId: id,
          oldValue: before,
          newValue: { paidAmount: payment.paidAmount, status: payment.status, amount, method: dto.method },
          description: `Additional payment ${amount} (${dto.method}) for ${payment.receiptNumber}`,
          meta,
        },
        manager,
      );
      return payment.status;
    });
    this.realtime.paymentUpdated({ id, status });
    if (status === PaymentStatus.PAID) this.telegramBot.deliverPaid(id);
    return this.findOne(id);
  }

  async refund(id: string, amountInput: number | undefined, reason: string, user: AuthUser, meta: RequestMeta): Promise<Payment> {
    const { status, cancelled, alert } = await this.dataSource.transaction(async (manager) => {
      const payment = await this.lockPayment(manager, id);
      this.assertNotContractPayment(payment);
      if (payment.status === PaymentStatus.CANCELLED) throw new ConflictException('Payment is cancelled');
      const refundable = refundableAmount(payment);
      if (refundable <= 0) throw new ConflictException('Nothing to refund');
      await assertNotHeldOnline(manager, id);
      const amount = roundMoney(amountInput ?? refundable);
      const viaPayme = await paymeMoney(manager, id);
      if (amount > roundMoney(refundable - viaPayme)) {
        throw new ConflictException({ code: 'ONLINE_REFUND_AT_PROVIDER', message: `${viaPayme} was paid through Payme — refund it in the Payme Business cabinet, it is booked here by itself` });
      }
      const before = { refundedAmount: payment.refundedAmount, status: payment.status };
      await this.applyRefund(manager, payment, { amount, reason }, user.id);
      const cancelledTickets =
        payment.status === PaymentStatus.REFUNDED
          ? await this.queues.cancelTicketsOfPayment(manager, id, [QueueStatus.WAITING, QueueStatus.SKIPPED], `Refund: ${reason}`)
          : [];
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.REFUND,
          module: AUDIT_MODULES.PAYMENTS,
          entity: 'Payment',
          entityId: id,
          oldValue: before,
          newValue: { refundedAmount: payment.refundedAmount, status: payment.status, amount, reason, cancelledTickets: cancelledTickets.map((t) => t.ticketNumber) },
          description: `Refund ${amount} for ${payment.receiptNumber}: ${reason}`,
          meta,
        },
        manager,
      );
      return { status: payment.status, cancelled: cancelledTickets, alert: { receiptNumber: payment.receiptNumber, patientId: payment.patientId, amount, reason } };
    });
    this.queues.emitUpdated(cancelled);
    this.realtime.paymentUpdated({ id, status });
    void this.alertPayment('PAYMENT_REFUND', alert, [{ label: 'Qaytarilgan summa', value: formatMoney(alert.amount) }, { label: 'Sabab', value: alert.reason }], user);
    return this.findOne(id);
  }

  async cancel(id: string, reason: string, user: AuthUser, meta: RequestMeta): Promise<Payment> {
    const { tickets: cancelled, payment: before } = await this.dataSource.transaction(async (manager) => {
      const payment = await this.lockPayment(manager, id);
      this.assertNotContractPayment(payment);
      if (payment.status === PaymentStatus.CANCELLED) throw new ConflictException('Payment is already cancelled');
      await assertNotHeldOnline(manager, id);
      await this.dayClose.assertOpen(manager, await this.paymentDays(manager, payment));
      if (roundMoney(payment.paidAmount - payment.refundedAmount) > 0) {
        throw new ConflictException('Payment has money received — refund it instead of cancelling');
      }
      await manager.getRepository(Payment).update(id, {
        status: PaymentStatus.CANCELLED,
        remainingAmount: 0,
        cancelReason: reason,
      });
      const tickets = await this.queues.cancelTicketsOfPayment(
        manager,
        id,
        [QueueStatus.WAITING, QueueStatus.CALLED, QueueStatus.SKIPPED],
        `Payment cancelled: ${reason}`,
      );
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.CANCEL,
          module: AUDIT_MODULES.PAYMENTS,
          entity: 'Payment',
          entityId: id,
          oldValue: { status: payment.status },
          newValue: { status: PaymentStatus.CANCELLED, reason, cancelledTickets: tickets.map((t) => t.ticketNumber) },
          description: `Payment ${payment.receiptNumber} cancelled: ${reason}`,
          meta,
        },
        manager,
      );
      return { tickets, payment };
    });
    this.queues.emitUpdated(cancelled);
    this.realtime.paymentUpdated({ id, status: PaymentStatus.CANCELLED });
    void this.alertPayment('PAYMENT_CANCEL', before, [{ label: 'Summa', value: formatMoney(before.totalAmount) }, { label: 'Sabab', value: reason }], user);
    return this.findOne(id);
  }

  /**
   * Soft delete (spec §5.4): the payment, its items and money movements drop out of every list and report.
   * Unstarted tickets are cancelled; a visit in progress blocks the delete, finished visits stay.
   */
  async remove(id: string, reason: string, user: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    const { cancelled, status, payment: removedPayment } = await this.dataSource.transaction(async (manager) => {
      const payment = await this.lockPayment(manager, id);
      this.assertNotContractPayment(payment);
      await assertNotHeldOnline(manager, id);
      await assertNoOnlineMoney(manager, id);
      await this.dayClose.assertOpen(manager, await this.paymentDays(manager, payment));
      // Lock order: payment → day lock → tickets (same as cancel / refund), so a doctor cannot start a visit meanwhile
      const tickets = await manager
        .getRepository(QueueTicket)
        .createQueryBuilder('t')
        .setLock('pessimistic_write')
        .where('t.paymentId = :id', { id })
        .getMany();
      if (tickets.some((t) => t.status === QueueStatus.IN_PROGRESS)) {
        throw new ConflictException({ code: 'TICKETS_IN_PROGRESS', message: 'A visit of this payment is in progress — finish or cancel it first' });
      }
      await manager.getRepository(Payment).update(id, { deletedAt: new Date(), deletedById: user.id, deleteReason: reason });
      const cancelledTickets = await this.queues.cancelTicketsOfPayment(
        manager,
        id,
        [QueueStatus.WAITING, QueueStatus.CALLED, QueueStatus.SKIPPED],
        `To‘lov o‘chirildi: ${reason}`,
      );
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.DELETE,
          module: AUDIT_MODULES.PAYMENTS,
          entity: 'Payment',
          entityId: id,
          oldValue: {
            receiptNumber: payment.receiptNumber,
            status: payment.status,
            method: payment.method,
            totalAmount: payment.totalAmount,
            paidAmount: payment.paidAmount,
            refundedAmount: payment.refundedAmount,
          },
          newValue: { deleted: true, reason, cancelledTickets: cancelledTickets.map((t) => t.ticketNumber) },
          description: `Payment ${payment.receiptNumber} deleted: ${reason}`,
          meta,
        },
        manager,
      );
      return { cancelled: cancelledTickets, status: payment.status, payment };
    });
    this.queues.emitUpdated(cancelled);
    this.realtime.paymentUpdated({ id, status });
    void this.alertPayment(
      'PAYMENT_DELETE',
      removedPayment,
      [
        { label: 'Summa', value: formatMoney(removedPayment.totalAmount) },
        { label: 'To‘langan', value: formatMoney(removedPayment.paidAmount - removedPayment.refundedAmount) },
        { label: 'Sabab', value: reason },
      ],
      user,
    );
    return { ok: true };
  }

  /**
   * PATCH /payments/:id (spec §5.3, D6). One transaction with the payment row locked:
   * services (re-issued tickets) → total → method / contract → paid → the single movement corrected in place → payment
   * → audit. Events go out after commit.
   */
  async edit(id: string, dto: EditPaymentDto, user: AuthUser, meta: RequestMeta): Promise<Payment> {
    const tz = await this.settings.getTimezone();
    const { removed, issued, status, cut, wasPaid } = await this.dataSource.transaction(async (manager) => {
      const payment = await this.lockPayment(manager, id, true);
      const items = await manager.getRepository(PaymentItem).find({ where: { paymentId: id } });
      const txs = await manager.getRepository(PaymentTransaction).find({ where: { paymentId: id }, order: { createdAt: 'ASC' } });
      const movements = txs.filter((t) => t.type === PaymentTransactionType.PAYMENT);
      const movement = movements.length === 1 ? movements[0] : null;

      // What changes (an unchanged field is not a change: e.g. the same service list keeps the tickets)
      const itemsChanged = dto.items !== undefined && !sameLines(dto.items, items);
      const resolved = itemsChanged ? await this.packages.applyPricing(manager, await validateCheckoutItems(manager, dto.items!)) : null;
      const totalAmount = resolved ? sumMoney(resolved.map(lineAmount)) : payment.totalAmount;
      const method = dto.method ?? payment.method;
      const paidAmount = dto.paidAmount !== undefined ? roundMoney(dto.paidAmount) : Math.min(payment.paidAmount, totalAmount);
      if (paidAmount > totalAmount) throw new BadRequestException(`paidAmount (${paidAmount}) exceeds total (${totalAmount})`);
      // the movement keeps its own method unless a method is sent
      const txMethod = dto.method ?? movement?.method ?? method;
      const moneyChanged = paidAmount !== payment.paidAmount || method !== payment.method || (!!movement && movement.method !== txMethod);

      const check = checkEditable(
        {
          status: payment.status,
          refundedAmount: payment.refundedAmount,
          patientContractId: payment.patientContractId,
          deletedAt: payment.deletedAt,
          createdDay: dateInTz(tz, payment.createdAt),
          txDays: txs.map((t) => dateInTz(tz, t.createdAt)),
          paymentTxCount: movements.length,
        },
        { items: itemsChanged, money: moneyChanged },
      );
      if (!check.ok) {
        if (check.reason === 'CONTRACT_PAYMENT') this.assertNotContractPayment(payment);
        throw new ConflictException({ code: 'PAYMENT_NOT_EDITABLE', message: EDIT_BLOCK_MESSAGES[check.reason], details: { reason: check.reason } });
      }
      await assertNotHeldOnline(manager, id);
      if (moneyChanged) await assertNoOnlineMoney(manager, id);
      // 4.5: the created day and every movement day must be open (same advisory lock as the day close)
      await this.dayClose.assertOpen(manager, [dateInTz(tz, payment.createdAt), ...txs.map((t) => dateInTz(tz, t.createdAt))]);

      // Method / contract: other methods carry no contract; the contract is checked only when it changes (same rule as
      // checkout, spec §6.4: active, within its period, the patient on its list if it has one), so a services-only
      // edit of a CONTRACT payment neither needs nor re-checks it
      let contractId: string | null = null;
      if (method === PaymentMethod.CONTRACT) {
        contractId = dto.contractId ?? payment.contractId;
        const contractChanged = method !== payment.method || contractId !== payment.contractId;
        if (contractChanged) {
          if (!contractId) throw new BadRequestException('contractId is required when method = CONTRACT');
          await this.orgContracts.assertContractUsable(manager, contractId, payment.patientId);
        }
      }
      if (!itemsChanged && !moneyChanged && contractId === payment.contractId) throw new BadRequestException('Nothing to change');

      // 1. Services → new items and tickets
      const tickets = resolved ? await this.reissueTickets(manager, payment, resolved, user, tz) : { removed: [], issued: [] };
      // 5. The single PAYMENT movement is corrected in place (date and author kept)
      if (moneyChanged) await this.correctMovement(manager, payment, movement, paidAmount, txMethod, dto.reason);

      // 6. Payment
      const state = computePaymentState({ totalAmount, paidAmount, refundedAmount: 0 });
      await manager.getRepository(Payment).update(id, {
        totalAmount,
        paidAmount,
        remainingAmount: state.remainingAmount,
        status: state.status,
        method,
        contractId,
        editedAt: new Date(),
        editedById: user.id,
        editReason: dto.reason,
      });

      // 7. Audit — old and new values side by side
      const txsAfter = await manager.getRepository(PaymentTransaction).find({ where: { paymentId: id }, order: { createdAt: 'ASC' } });
      const ticketNumbers = (list: QueueTicket[]) => (resolved ? { tickets: list.map((t) => t.ticketNumber) } : {});
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.PAYMENTS,
          entity: 'Payment',
          entityId: id,
          oldValue: {
            items: items.map(itemView),
            method: payment.method,
            contractId: payment.contractId,
            totalAmount: payment.totalAmount,
            paidAmount: payment.paidAmount,
            status: payment.status,
            transactions: txs.map(txView),
            ...ticketNumbers(tickets.removed),
          },
          newValue: {
            items: resolved?.map((i) => itemView({ serviceId: i.service.id, doctorId: i.doctor.id, serviceName: i.service.name, price: i.service.price })),
            method,
            contractId,
            totalAmount,
            paidAmount,
            status: state.status,
            transactions: txsAfter.map(txView),
            ...ticketNumbers(tickets.issued),
            reason: dto.reason,
          },
          description: `Payment ${payment.receiptNumber} edited: ${dto.reason}`,
          meta,
        },
        manager,
      );
      const cut =
        totalAmount < payment.totalAmount || paidAmount < payment.paidAmount
          ? { receiptNumber: payment.receiptNumber, patientId: payment.patientId, totalBefore: payment.totalAmount, totalAfter: totalAmount, paidBefore: payment.paidAmount, paidAfter: paidAmount }
          : null;
      return { ...tickets, status: state.status, cut, wasPaid: payment.status === PaymentStatus.PAID };
    });
    // 8. Removed tickets leave the boards, new ones join
    this.queues.emitUpdated(removed.map((t) => Object.assign(t, { status: QueueStatus.CANCELLED })));
    this.queues.emitUpdated(issued);
    this.realtime.paymentUpdated({ id, status });
    if (cut) {
      void this.alertPayment(
        'PAYMENT_PRICE_CUT',
        cut,
        [
          { label: 'Jami', value: cut.totalAfter !== cut.totalBefore ? `${formatMoney(cut.totalBefore)} → ${formatMoney(cut.totalAfter)}` : null },
          { label: 'To‘langan', value: cut.paidAfter !== cut.paidBefore ? `${formatMoney(cut.paidBefore)} → ${formatMoney(cut.paidAfter)}` : null },
          { label: 'Sabab', value: dto.reason },
        ],
        user,
      );
    }
    if (status === PaymentStatus.PAID && !wasPaid) this.telegramBot.deliverPaid(id);
    return this.findOne(id);
  }

  /**
   * Edit step 1: replaces the payment's items and tickets. Every ticket must still be unstarted (WAITING / CANCELLED,
   * no visit) — otherwise `409 TICKETS_IN_PROGRESS`. New tickets get new numbers on the ORIGINAL queue day of the
   * removed tickets (M5: editing a past, still open day keeps its queue there), else the payment's own day.
   */
  private async reissueTickets(
    manager: EntityManager,
    payment: Payment,
    resolved: ResolvedItem[],
    user: AuthUser,
    tz: string,
  ): Promise<{ removed: QueueTicket[]; issued: QueueTicket[] }> {
    const tickets = await manager
      .getRepository(QueueTicket)
      .createQueryBuilder('t')
      .setLock('pessimistic_write')
      .where('t.paymentId = :id', { id: payment.id })
      .orderBy('t.id', 'ASC')
      .getMany();
    const visited = tickets.length
      ? new Set((await manager.getRepository(Visit).find({ where: { queueTicketId: In(tickets.map((t) => t.id)) } })).map((v) => v.queueTicketId))
      : new Set<string>();
    if (!checkTicketsChangeable(tickets.map((t) => ({ status: t.status, hasVisit: visited.has(t.id) })))) {
      throw new ConflictException({ code: 'TICKETS_IN_PROGRESS', message: 'A ticket of this payment was already called — its services cannot change' });
    }
    const removed = await this.queues.deleteUnstartedTicketsOfPayment(manager, payment.id);
    const queueDate = removed.map((t) => t.queueDate).sort()[0] ?? dateInTz(tz, payment.createdAt);
    await manager.getRepository(PaymentItem).delete({ paymentId: payment.id });
    const saved = await saveItemSnapshots(manager, payment.id, resolved);
    const issued = await this.queues.issueTickets(manager, {
      patientId: payment.patientId,
      paymentId: payment.id,
      createdById: user.id,
      queueDate,
      groups: ticketGroupsByDoctor(resolved, saved),
    });
    return { removed, issued };
  }

  /**
   * Edit step 5 (at most one PAYMENT movement): updated in place keeping its date and author, removed when nothing is
   * paid any more, or created with the payment's own date and cashier when money is added to an unpaid payment.
   */
  private async correctMovement(
    manager: EntityManager,
    payment: Payment,
    movement: PaymentTransaction | null,
    paidAmount: number,
    method: PaymentMethod,
    reason: string,
  ): Promise<void> {
    const txRepo = manager.getRepository(PaymentTransaction);
    if (movement && paidAmount > 0) await txRepo.update(movement.id, { amount: paidAmount, method });
    else if (movement) await txRepo.delete(movement.id);
    else if (paidAmount > 0) {
      await txRepo.insert({
        paymentId: payment.id,
        type: PaymentTransactionType.PAYMENT,
        method,
        amount: paidAmount,
        note: `Tahrir: ${reason}`,
        createdById: payment.createdById,
        createdAt: payment.createdAt,
      });
    }
  }

  async receipt(id: string, manager: EntityManager = this.dataSource.manager, scope: PaymentScope = null): Promise<Receipt> {
    const payment = await this.findOne(id, manager, scope);
    return this.buildReceipt(payment, payment.queueTickets ?? [], manager);
  }

  async buildReceipt(payment: Payment, tickets: QueueTicket[], manager: EntityManager = this.dataSource.manager): Promise<Receipt> {
    const s = await this.settings.getAll();
    const invite = await this.telegramBot.receiptInvite([...new Set(payment.items.map((i) => i.departmentId))]);
    const fiscal = await fiscalReceiptUrls(manager, payment.id);
    return {
      hospitalName: s.hospitalName,
      hospitalPhone: s.phone,
      hospitalAddress: s.address,
      header: s.receiptHeader,
      footer: s.receiptFooter,
      receiptNumber: payment.receiptNumber,
      date: payment.createdAt.toISOString(),
      patientName: fullName(payment.patient),
      patientCode: payment.patient?.patientCode ?? '',
      items: payment.items.map((i) => ({ name: i.serviceName, price: i.price, quantity: i.quantity, amount: i.amount, unit: i.unit, measure: i.measure, packageName: i.packageName })),
      totalAmount: payment.totalAmount,
      paidAmount: payment.paidAmount,
      remainingAmount: payment.remainingAmount,
      method: payment.method,
      contractNumber: payment.contract?.contractNumber ?? null,
      validUntil: receiptValidUntil(payment.createdAt, s.timezone, s.receiptValidityDays),
      status: payment.status,
      cashier: payment.createdBy ? `${payment.createdBy.lastName} ${payment.createdBy.firstName}` : '',
      tickets: tickets.map((t) => ({
        ticketNumber: t.ticketNumber,
        roomNumber: t.roomNumber,
        doctorName: shortDoctorName(t.doctor?.user),
        departmentName: t.department?.name ?? '',
        services: (t.services ?? []).map((x) => x.name),
      })),
      telegramBotUrl: invite?.url ?? null,
      telegramQr: invite?.qr ?? null,
      fiscal: await Promise.all(fiscal.map(async (url) => ({ url, qr: await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 1, width: 320 }) }))),
    };
  }

  /** Thermal-printer friendly (80 mm) receipt, in the requested language. */
  async receiptPdf(id: string, lang: Lang, scope: PaymentScope = null): Promise<{ buffer: Buffer; filename: string }> {
    const tr = translator(lang);
    const r = await this.receipt(id, undefined, scope);
    const tz = await this.settings.getTimezone();
    const height = 330 + r.items.length * 26 + r.tickets.length * 95 + (r.contractNumber ? 14 : 0) + (r.validUntil ? 14 : 0) + (r.telegramQr ? 130 : 0) + r.fiscal.length * 130;
    const doc = createPdf({ size: [RECEIPT_WIDTH, height], margin: RECEIPT_MARGIN, info: { Title: `${tr('receipt.title')} ${r.receiptNumber}` } });
    const width = RECEIPT_WIDTH - RECEIPT_MARGIN * 2;
    const line = () => {
      doc.moveDown(0.3);
      doc.font(PDF_FONTS.REGULAR).fontSize(8).text('-'.repeat(48), RECEIPT_MARGIN, doc.y, { align: 'center', width });
      doc.moveDown(0.3);
    };
    const row = (left: string, right: string, bold = false) => {
      doc.font(bold ? PDF_FONTS.BOLD : PDF_FONTS.REGULAR).fontSize(8.5);
      const y = doc.y;
      doc.text(left, RECEIPT_MARGIN, y, { width: width * 0.62 });
      const leftBottom = doc.y;
      doc.text(right, RECEIPT_MARGIN + width * 0.62, y, { width: width * 0.38, align: 'right' });
      doc.y = Math.max(leftBottom, doc.y);
    };

    doc.font(PDF_FONTS.BOLD).fontSize(12).text(r.hospitalName.toUpperCase(), { align: 'center', width });
    doc.font(PDF_FONTS.REGULAR).fontSize(7.5).text(r.hospitalAddress, { align: 'center', width }).text(r.hospitalPhone, { align: 'center', width });
    if (r.header) doc.moveDown(0.2).fontSize(7.5).text(r.header, RECEIPT_MARGIN, doc.y, { align: 'center', width });
    line();
    row(tr('receipt.receipt'), r.receiptNumber);
    row(tr('receipt.date'), formatDateTime(new Date(r.date), tz));
    if (r.validUntil) row(tr('receipt.validUntil'), r.validUntil.split('-').reverse().join('.'), true);
    row(tr('receipt.patient'), r.patientName);
    row(tr('receipt.id'), r.patientCode);
    line();
    doc.font(PDF_FONTS.BOLD).fontSize(8.5).text(tr('receipt.services'), RECEIPT_MARGIN, doc.y, { width });
    for (const item of r.items) row(item.measure ? `${item.name} ${item.measure} ${item.unit === 'M2' ? 'kv.m' : item.unit === 'M3' ? 'kub.m' : 'ochko'}` : item.quantity > 1 ? `${item.name} ×${item.quantity}` : item.name, formatMoney(item.amount));
    line();
    row(tr('receipt.total'), `${formatMoney(r.totalAmount)} UZS`, true);
    row(tr('receipt.paid'), `${formatMoney(r.paidAmount)} UZS`);
    if (r.remainingAmount > 0) row(tr('receipt.remaining'), `${formatMoney(r.remainingAmount)} UZS`);
    row(tr('receipt.method'), tr(`enum.paymentMethod.${r.method}`));
    if (r.contractNumber) row(tr('receipt.contract'), r.contractNumber);
    if (r.cashier) row(tr('receipt.cashier'), r.cashier);
    for (const t of r.tickets) {
      line();
      doc.font(PDF_FONTS.REGULAR).fontSize(8).text(tr('receipt.ticketNumber'), RECEIPT_MARGIN, doc.y, { align: 'center', width });
      doc.font(PDF_FONTS.BOLD).fontSize(26).text(t.ticketNumber, { align: 'center', width });
      doc.font(PDF_FONTS.BOLD).fontSize(10).text(`${tr('receipt.room')}: ${t.roomNumber ?? '-'}`, { align: 'center', width });
      doc.font(PDF_FONTS.REGULAR).fontSize(7.5).text(`${t.doctorName} · ${t.departmentName}`, { align: 'center', width });
    }
    const qrBlock = (title: string, qr: string) => {
      line();
      doc.font(PDF_FONTS.BOLD).fontSize(8).text(title, RECEIPT_MARGIN, doc.y, { align: 'center', width });
      const size = 90;
      const top = doc.y + 4;
      doc.image(Buffer.from(qr.split(',')[1], 'base64'), RECEIPT_MARGIN + (width - size) / 2, top, { width: size, height: size });
      doc.y = top + size + 4;
    };
    for (const f of r.fiscal) qrBlock(tr('receipt.fiscal'), f.qr);
    if (r.telegramQr) qrBlock(tr('receipt.telegram'), r.telegramQr);
    line();
    if (r.footer) doc.fontSize(7.5).text(r.footer, RECEIPT_MARGIN, doc.y, { align: 'center', width });
    return { buffer: await pdfToBuffer(doc), filename: `receipt-${r.receiptNumber}.pdf` };
  }

  /** A scoped user may change a payment only when every service of it belongs to their departments. */
  async assertWritable(id: string, scope: PaymentScope): Promise<void> {
    if (!scope) return;
    const rows: { inside: boolean }[] = await this.dataSource.query(
      'SELECT department_id = ANY($2::uuid[]) AS inside FROM payment_items WHERE payment_id = $1',
      [id, scope],
    );
    if (!rows.some((r) => r.inside)) throw new NotFoundException('Payment not found');
    if (rows.some((r) => !r.inside)) throw new ForbiddenException('This payment also has services of other departments');
  }

  /** A scoped user may put only services of their departments on a payment. */
  async assertServicesInScope(serviceIds: string[], scope: PaymentScope): Promise<void> {
    if (!scope || !serviceIds.length) return;
    const [row]: { n: number }[] = await this.dataSource.query(
      'SELECT COUNT(*)::int AS n FROM services WHERE id = ANY($1::uuid[]) AND NOT (department_id = ANY($2::uuid[]))',
      [serviceIds, scope],
    );
    if (Number(row?.n ?? 0) > 0) throw new ForbiddenException('Services of other departments are not allowed');
  }

  /**
   * Row lock of a payment for every money change. FOR NO KEY UPDATE (not FOR UPDATE): it still excludes other payment
   * writers, but lets a concurrent day close insert `day_closure_items` rows referencing the payment (FK check = KEY
   * SHARE) — otherwise edit (payment lock → day lock) and close (day lock → FK on the payment) would deadlock.
   * `withDeleted` lets the edit answer `409 PAYMENT_NOT_EDITABLE (DELETED)` instead of 404.
   */
  async lockPayment(manager: EntityManager, id: string, withDeleted = false): Promise<Payment> {
    const payment = await manager.getRepository(Payment).findOne({ where: { id }, withDeleted, lock: { mode: 'for_no_key_update' } });
    if (!payment) throw new NotFoundException('Payment not found');
    return payment;
  }

  /** Clinic days a payment touches: its created day and every money movement day (spec §4.5). */
  private async paymentDays(manager: EntityManager, payment: Payment): Promise<string[]> {
    const tz = await this.settings.getTimezone();
    const txs = await manager.getRepository(PaymentTransaction).find({ where: { paymentId: payment.id }, select: { createdAt: true } });
    return [dateInTz(tz, payment.createdAt), ...txs.map((t) => dateInTz(tz, t.createdAt))];
  }

  private assertNotContractPayment(payment: Payment): void {
    if (payment.patientContractId) {
      throw new ConflictException({
        code: 'CONTRACT_PAYMENT_LOCKED',
        message: 'This payment belongs to a patient contract — use the contract endpoints',
      });
    }
  }
}
