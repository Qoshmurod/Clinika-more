import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuditAction, KioskRequestStatus, PaymentMethod, PaymentTransactionType } from '../../common/constants/enums';
import { hasAnyPermission } from '../../common/permissions/effective-permissions';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { roundMoney, sumMoney } from '../../common/utils/money.util';
import { isUniqueViolation } from '../../common/utils/pg-error.util';
import { dateInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AppointmentsService } from '../appointments/appointments.service';
import { AuditService } from '../audit/audit.service';
import { DayCloseService } from '../day-close/day-close.service';
import { KioskRequest } from '../kiosk/entities/kiosk-request.entity';
import { OrganizationContractsService } from '../organization-contracts/organization-contracts.service';
import { Patient } from '../patients/entities/patient.entity';
import { PatientsService } from '../patients/patients.service';
import { computePaymentState } from '../payments/domain/payment-status';
import { Contract } from '../payments/entities/contract.entity';
import { PaymentTransaction } from '../payments/entities/payment-transaction.entity';
import { Payment } from '../payments/entities/payment.entity';
import { PaymentsService } from '../payments/payments.service';
import { Receipt } from '../payments/receipt.types';
import { QueueTicket } from '../queues/entities/queue-ticket.entity';
import { QueuesService } from '../queues/queues.service';
import { RealtimeService } from '../realtime/realtime.service';
import { SettingsService } from '../settings/settings.service';
import { backdatedInstant, resolveBackdate } from './backdate';
import { ServicePackagesService } from '../service-packages/service-packages.service';
import { lineAmount, saveItemSnapshots, ticketGroupsByDoctor, validateCheckoutItems } from './checkout-validation';
import { CheckoutDto } from './dto/checkout.dto';

export interface CheckoutResult {
  patient: Patient;
  payment: Payment;
  tickets: QueueTicket[];
  receipt: Receipt;
}

const IDEMPOTENCY_CONSTRAINT = 'uq_payments_idempotency_key';

/**
 * The core business transaction: patient → payment (+items, contract, first money movement)
 * → queue tickets (one per doctor) → kiosk request processed → audit. All or nothing.
 */
@Injectable()
export class RegistrationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly patients: PatientsService,
    private readonly payments: PaymentsService,
    private readonly queues: QueuesService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
    private readonly orgContracts: OrganizationContractsService,
    private readonly dayClose: DayCloseService,
    private readonly packages: ServicePackagesService,
    private readonly appointments: AppointmentsService,
  ) {}

  async checkout(dto: CheckoutDto, user: AuthUser, meta: RequestMeta): Promise<CheckoutResult> {
    const existing = await this.findByIdempotencyKey(dto.idempotencyKey);
    if (existing) return this.buildResult(existing.id);

    let paymentId: string;
    try {
      paymentId = await this.dataSource.transaction('READ COMMITTED', (manager) => this.execute(manager, dto, user, meta));
    } catch (error) {
      // A concurrent request with the same key won the race → return its result.
      if (isUniqueViolation(error, IDEMPOTENCY_CONSTRAINT)) {
        const winner = await this.findByIdempotencyKey(dto.idempotencyKey);
        if (winner) return this.buildResult(winner.id);
      }
      throw error;
    }

    const result = await this.buildResult(paymentId);
    this.queues.emitUpdated(result.tickets);
    if (dto.kioskRequestId) this.realtime.kioskUpdated({ id: dto.kioskRequestId, status: KioskRequestStatus.PROCESSED });
    this.realtime.paymentUpdated({ id: paymentId, status: result.payment.status });
    return result;
  }

  /** Deleted payments still own their key (unique index) — a retry of a deleted checkout must not create a new one. */
  private async findByIdempotencyKey(key: string): Promise<Payment | null> {
    const payment = await this.dataSource
      .getRepository(Payment)
      .findOne({ where: { idempotencyKey: key }, select: { id: true, deletedAt: true }, withDeleted: true });
    if (payment?.deletedAt) throw new ConflictException('This checkout was saved and its payment has since been deleted — start a new checkout');
    return payment;
  }

  private async buildResult(paymentId: string): Promise<CheckoutResult> {
    const payment = await this.payments.findOne(paymentId);
    const tickets = payment.queueTickets ?? [];
    const patient = await this.patients.findOne(payment.patientId);
    const receipt = await this.payments.buildReceipt(payment, tickets);
    return { patient, payment, tickets, receipt };
  }

  private async execute(manager: EntityManager, dto: CheckoutDto, user: AuthUser, meta: RequestMeta): Promise<string> {
    const tz = await this.settings.getTimezone();

    // 0. Backdated (forgotten) payment: an earlier, still open day — super admin or PAYMENTS_BACKDATE only.
    //    A closed day must be reopened first, so its cash is confirmed again by the next close.
    const backdate = resolveBackdate(dto.paymentDate, dateInTz(tz));
    if (backdate) {
      if (!hasAnyPermission(user, ['PAYMENTS_BACKDATE'])) throw new ForbiddenException('Entering a payment for an earlier day needs PAYMENTS_BACKDATE');
      if (dto.kioskRequestId) throw new BadRequestException('A kiosk request is always booked on today');
      if (dto.appointmentId) throw new BadRequestException('An appointment is always checked in on its own day');
      await this.dayClose.assertOpen(manager, [backdate]);
    }
    const bookedAt = backdate ? backdatedInstant(backdate, tz) : undefined;

    // 1. Kiosk request (locked so two registrars cannot process it twice)
    let kioskRequest: KioskRequest | null = null;
    if (dto.kioskRequestId) {
      kioskRequest = await manager
        .getRepository(KioskRequest)
        .findOne({ where: { id: dto.kioskRequestId }, lock: { mode: 'pessimistic_write' } });
      if (!kioskRequest) throw new NotFoundException('Kiosk request not found');
      if (![KioskRequestStatus.NEW, KioskRequestStatus.IN_REVIEW].includes(kioskRequest.status)) {
        throw new ConflictException(`Kiosk request is already ${kioskRequest.status}`);
      }
    }

    // 2. Services & doctors validation
    const items = await this.packages.applyPricing(manager, await validateCheckoutItems(manager, dto.items));
    const totalAmount = sumMoney(items.map(lineAmount));
    const paidAmount = roundMoney(dto.paidAmount);
    if (paidAmount > totalAmount) throw new BadRequestException(`paidAmount (${paidAmount}) exceeds total (${totalAmount})`);

    // 3. Patient
    let patient: Patient;
    if (dto.patientId) {
      const found = await manager.getRepository(Patient).findOne({ where: { id: dto.patientId } });
      if (!found) throw new NotFoundException('Patient not found');
      patient = found;
    } else if (dto.patient) {
      if (!hasAnyPermission(user, ['PATIENTS_CREATE'])) throw new ForbiddenException('Registering a new patient needs PATIENTS_CREATE');
      patient = await this.patients.createWithManager(manager, dto.patient, user.id, meta);
    } else {
      throw new BadRequestException('patientId or patient is required');
    }

    // 4. Contract (SHARTNOMA): an active organization contract; a listed one admits only its members —
    //    a patient created by this checkout is not on any list yet (spec §6.4)
    let contract: Contract | null = null;
    if (dto.method === PaymentMethod.CONTRACT) {
      contract = await this.orgContracts.assertContractUsable(manager, dto.contractId!, dto.patientId ? patient.id : null);
    }

    // 5. Payment + items + first transaction
    const receiptNumber = await this.payments.nextReceiptNumber(manager, tz, backdate ?? dateInTz(tz));
    const state = computePaymentState({ totalAmount, paidAmount, refundedAmount: 0 });
    const paymentRepo = manager.getRepository(Payment);
    const payment = await paymentRepo.save(
      paymentRepo.create({
        receiptNumber,
        idempotencyKey: dto.idempotencyKey,
        patientId: patient.id,
        totalAmount,
        paidAmount,
        refundedAmount: 0,
        remainingAmount: state.remainingAmount,
        status: state.status,
        method: dto.method,
        contractId: contract?.id ?? null,
        note: dto.note ?? null,
        createdById: user.id,
        ...(bookedAt ? { createdAt: bookedAt } : {}),
      }),
    );
    const savedItems = await saveItemSnapshots(manager, payment.id, items);
    if (paidAmount > 0) {
      await manager.getRepository(PaymentTransaction).insert({
        paymentId: payment.id,
        type: PaymentTransactionType.PAYMENT,
        method: dto.method,
        amount: paidAmount,
        createdById: user.id,
        ...(bookedAt ? { createdAt: bookedAt } : {}),
      });
    }

    // Before the tickets: they take the booked time from the appointment of this payment
    if (dto.appointmentId) await this.appointments.arrive(manager, dto.appointmentId, { patientId: patient.id, paymentId: payment.id, today: dateInTz(tz) }, user, meta);

    // 6. Queue tickets — one per doctor, numbered by the department prefix of its first service. A backdated payment
    //    gets tickets on its own day; an unseen patient is moved to today from "O‘tgan kunlardan qolgan bemorlar".
    const queueDate = backdate ?? dateInTz(tz);
    const tickets = await this.queues.issueTickets(manager, {
      patientId: patient.id,
      paymentId: payment.id,
      createdById: user.id,
      queueDate,
      groups: ticketGroupsByDoctor(items, savedItems),
    });
    const ticketNumbers = tickets.map((t) => t.ticketNumber);

    // 7. Kiosk request → PROCESSED
    if (kioskRequest) {
      await manager.getRepository(KioskRequest).update(kioskRequest.id, {
        status: KioskRequestStatus.PROCESSED,
        processedById: user.id,
        processedAt: new Date(),
        paymentId: payment.id,
      });
    }

    // 8. Audit (same transaction)
    await this.audit.log(
      {
        userId: user.id,
        action: AuditAction.PAYMENT,
        module: AUDIT_MODULES.PAYMENTS,
        entity: 'Payment',
        entityId: payment.id,
        newValue: {
          receiptNumber,
          patientId: patient.id,
          totalAmount,
          paidAmount,
          method: dto.method,
          status: state.status,
          contractNumber: contract?.contractNumber ?? null,
          services: items.map((i) => i.service.code),
          tickets: ticketNumbers,
          kioskRequest: kioskRequest?.number ?? null,
          backdatedTo: backdate,
        },
        description: `Payment ${receiptNumber}: ${totalAmount} UZS (${dto.method}), tickets ${ticketNumbers.join(', ')}${backdate ? `, entered for ${backdate}` : ''}`,
        meta,
      },
      manager,
    );
    await this.audit.log(
      {
        userId: user.id,
        action: AuditAction.CREATE,
        module: AUDIT_MODULES.QUEUES,
        entity: 'QueueTicket',
        entityId: payment.id,
        newValue: { tickets: ticketNumbers, queueDate },
        description: `Queue tickets created: ${ticketNumbers.join(', ')}`,
        meta,
      },
      manager,
    );
    return payment.id;
  }
}
