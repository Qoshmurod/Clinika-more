import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { DataSource, EntityManager, In, SelectQueryBuilder } from 'typeorm';
import { AuditAction, ContractPaymentStatus, PatientContractStatus, PaymentMethod, QueueStatus } from '../../common/constants/enums';
import { hasAnyPermission } from '../../common/permissions/effective-permissions';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike, resolveSort } from '../../common/dto/pagination-query.dto';
import { PaymentScope, paymentScopeOf } from '../../common/permissions/payment-scope';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { roundMoney, sumMoney } from '../../common/utils/money.util';
import { dateInTz, dayRangeToUtc } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService, diffObjects } from '../audit/audit.service';
import { resolveServiceDoctorPairs } from '../doctors/doctor-assignment';
import { Patient } from '../patients/entities/patient.entity';
import { computePaymentState } from '../payments/domain/payment-status';
import { PaymentItem } from '../payments/entities/payment-item.entity';
import { Payment } from '../payments/entities/payment.entity';
import { PaymentsService } from '../payments/payments.service';
import { QueueTicket } from '../queues/entities/queue-ticket.entity';
import { QueuesService } from '../queues/queues.service';
import { RealtimeService } from '../realtime/realtime.service';
import { OrganizationContractsService } from '../organization-contracts/organization-contracts.service';
import { MedicalService } from '../services/entities/service.entity';
import { SettingsService } from '../settings/settings.service';
import { ContractNumberService } from './contract-number.service';
import { asHttp, lockContract, lockContractPayment, netPaidOf, syncContractState, toUsageItem } from './contract-state';
import { ContractListItemView, ContractVerification, ContractView, presentContract, presentListItem } from './contract.presenter';
import { consumedValue, ContractCommand, nextContractStatus, patientInitials } from './domain/contract-rules';
import { CONTRACT_ITEM_DEPARTMENT_SQL, scopeAccess, scopeContract } from './domain/contract-scope';
import { ContractQueryDto } from './dto/contract-query.dto';
import { ActivateContractDto } from './dto/contract-payment.dto';
import { CancelContractDto, ContractItemInputDto, CreateContractDto, UpdateContractDto } from './dto/contract.dto';
import { PatientContractItem } from './entities/patient-contract-item.entity';
import { PatientContract } from './entities/patient-contract.entity';

const SORTS = { createdAt: 'c.createdAt', contractNumber: 'c.contractNumber', totalAmount: 'c.totalAmount' };
const VERIFY_TOKEN = /^[A-Za-z0-9_-]{20,64}$/;
const PATIENT_FIELDS =['p.id', 'p.patientCode', 'p.firstName', 'p.lastName', 'p.middleName', 'p.phone', 'p.birthDate', 'p.passport', 'p.address'];

type ItemDraft = Pick<
  PatientContractItem,
  'serviceId' | 'doctorId' | 'serviceName' | 'serviceCode' | 'quantity' | 'catalogPrice' | 'priceAtMoment' | 'usedQuantity' | 'paymentItemId'
>;
type Snapshotable = Pick<PatientContract, 'id' | 'diagnosis' | 'allowCredit' | 'validUntil' | 'paymentTerms' | 'payerContractId' | 'totalAmount'>;

const totalOf = (items: ItemDraft[]): number => sumMoney(items.map((i) => roundMoney(i.priceAtMoment * i.quantity)));

@Injectable()
export class PatientContractsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly numbers: ContractNumberService,
    private readonly payments: PaymentsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
    private readonly queues: QueuesService,
    private readonly orgContracts: OrganizationContractsService,
  ) {}

  async findAll(query: ContractQueryDto, scope: PaymentScope = null): Promise<Paginated<ContractListItemView>> {
    const tz = await this.settings.getTimezone();
    const idsQb = this.dataSource.getRepository(PatientContract).createQueryBuilder('c').leftJoin('c.patient', 'p').select('c.id', 'id');
    if (scope) {
      idsQb.andWhere(`EXISTS (SELECT 1 FROM patient_contract_items i WHERE i.contract_id = c.id AND ${CONTRACT_ITEM_DEPARTMENT_SQL} = ANY(:scopeDeps))`, {
        scopeDeps: scope,
      });
    }
    if (query.status?.length) idsQb.andWhere('c.status IN (:...status)', { status: query.status });
    if (query.paymentStatus?.length) idsQb.andWhere('c.paymentStatus IN (:...paymentStatus)', { paymentStatus: query.paymentStatus });
    if (query.patientId) idsQb.andWhere('c.patientId = :patientId', { patientId: query.patientId });
    const range = dayRangeToUtc(tz, query.dateFrom, query.dateTo);
    if (range.from) idsQb.andWhere('c.createdAt >= :from', { from: range.from });
    if (range.to) idsQb.andWhere('c.createdAt < :to', { to: range.to });
    if (query.search) {
      idsQb.andWhere(
        "(c.contractNumber ILIKE :s ESCAPE '\\' OR p.firstName ILIKE :s ESCAPE '\\' OR p.lastName ILIKE :s ESCAPE '\\' OR p.phone ILIKE :s ESCAPE '\\' OR p.patientCode ILIKE :s ESCAPE '\\')",
        { s: `%${escapeLike(query.search)}%` },
      );
    }
    idsQb.orderBy(resolveSort(query.sortBy, SORTS), query.sortOrder).addOrderBy('c.id');
    const total = await idsQb.getCount();
    const ids = (await idsQb.offset(query.skip).limit(query.limit).getRawMany<{ id: string }>()).map((r) => r.id);
    if (!ids.length) return paginated([], total, query.page, query.limit);
    const rows = await this.baseQuery().where('c.id IN (:...ids)', { ids }).getMany();
    const departments = await this.lineDepartments(ids, scope);
    const byId = new Map(rows.map((r) => [r.id, scopeContract(r, departments, scope)]));
    const items = ids.map((id) => byId.get(id)).filter((r): r is PatientContract => Boolean(r)).map(presentListItem);
    return paginated(items, total, query.page, query.limit);
  }

  /** With a scope: 404 when no line belongs to it, otherwise only its lines and their share of the money. */
  async findOne(id: string, scope: PaymentScope = null): Promise<ContractView> {
    const contract = await this.baseQuery().where('c.id = :id', { id }).orderBy('i.serviceCode', 'ASC').getOne();
    if (!contract) throw new NotFoundException('Contract not found');
    const lines = contract.items?.length ?? 0;
    const departments = await this.lineDepartments([id], scope);
    if (scopeAccess([...departments.values()], scope) === 'none') throw new NotFoundException('Contract not found');
    scopeContract(contract, departments, scope);
    const ref = await this.dataSource.getRepository(Payment).findOne({ where: { patientContractId: id }, select: { id: true } });
    const payment = ref ? await this.payments.findOne(ref.id, undefined, scope) : null;
    const view = presentContract(contract, payment);
    if (view.items.length < lines) view.scopedPartial = true;
    return view;
  }

  /** The whole contract (PDF, every change) is for users whose departments cover all its lines — same rule as payments. */
  async assertInScope(id: string, scope: PaymentScope): Promise<void> {
    if (!scope) return;
    const access = scopeAccess([...(await this.lineDepartments([id], scope)).values()], scope);
    if (access === 'none') throw new NotFoundException('Contract not found');
    if (access === 'some') throw new ForbiddenException('This contract also has services of other departments');
  }

  /** Line id → department id; not needed (empty) without a scope. */
  private async lineDepartments(contractIds: string[], scope: PaymentScope): Promise<Map<string, string>> {
    if (!scope) return new Map();
    const rows: { id: string; department_id: string }[] = await this.dataSource.query(
      `SELECT i.id, ${CONTRACT_ITEM_DEPARTMENT_SQL} AS department_id FROM patient_contract_items i WHERE i.contract_id = ANY($1::uuid[])`,
      [contractIds],
    );
    return new Map(rows.map((r) => [r.id, r.department_id]));
  }

  async create(dto: CreateContractDto, user: AuthUser, meta: RequestMeta): Promise<ContractView> {
    const scope = paymentScopeOf(user);
    await this.payments.assertServicesInScope(dto.items.map((i) => i.serviceId), scope);
    const id = await this.dataSource.transaction(async (manager) => {
      const tz = await this.settings.getTimezone();
      const patient = await manager.getRepository(Patient).findOne({ where: { id: dto.patientId }, select: { id: true } });
      if (!patient) throw new NotFoundException('Patient not found');
      this.assertValidUntil(dto.validUntil, tz);
      const items = await this.buildItems(manager, dto.items);
      const repo = manager.getRepository(PatientContract);
      const contract = await repo.save(
        repo.create({
          contractNumber: await this.numbers.next(manager, Number(dateInTz(tz).slice(0, 4))),
          patientId: dto.patientId,
          diagnosis: dto.diagnosis,
          status: PatientContractStatus.DRAFT,
          totalAmount: totalOf(items),
          paidAmount: 0,
          paymentStatus: ContractPaymentStatus.UNPAID,
          allowCredit: dto.allowCredit ?? false,
          payerContractId: await this.resolvePayer(manager, dto.payerContractId, dto.patientId),
          validUntil: dto.validUntil?.slice(0, 10) ?? null,
          paymentTerms: dto.paymentTerms ?? null,
          verificationToken: randomBytes(32).toString('base64url'),
          createdById: user.id,
        }),
      );
      await manager.getRepository(PatientContractItem).insert(items.map((item) => ({ ...item, contractId: contract.id })));
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.CREATE,
          module: AUDIT_MODULES.CONTRACTS,
          entity: 'PatientContract',
          entityId: contract.id,
          newValue: { contractNumber: contract.contractNumber, patientId: dto.patientId, ...(await this.snapshot(manager, contract)) },
          description: `Contract ${contract.contractNumber} drafted`,
          meta,
        },
        manager,
      );
      return contract.id;
    });
    return this.findOne(id, scope);
  }

  async update(id: string, dto: UpdateContractDto, user: AuthUser, meta: RequestMeta): Promise<ContractView> {
    const scope = paymentScopeOf(user);
    await this.assertInScope(id, scope);
    if (dto.items) await this.payments.assertServicesInScope(dto.items.map((i) => i.serviceId), scope);
    await this.dataSource.transaction(async (manager) => {
      const contract = await lockContract(manager, id);
      asHttp(() => nextContractStatus(ContractCommand.UPDATE, contract.status));
      const tz = await this.settings.getTimezone();
      const before = await this.snapshot(manager, contract);
      const patch: Partial<PatientContract> = {};
      if (dto.diagnosis !== undefined) patch.diagnosis = dto.diagnosis;
      if (dto.allowCredit !== undefined) patch.allowCredit = dto.allowCredit;
      if (dto.paymentTerms !== undefined) patch.paymentTerms = dto.paymentTerms;
      if (dto.validUntil !== undefined) {
        this.assertValidUntil(dto.validUntil, tz);
        patch.validUntil = dto.validUntil?.slice(0, 10) ?? null;
      }
      if (dto.payerContractId !== undefined) patch.payerContractId = await this.resolvePayer(manager, dto.payerContractId, contract.patientId);
      if (dto.items) {
        const items = await this.buildItems(manager, dto.items);
        await manager.getRepository(PatientContractItem).delete({ contractId: id });
        await manager.getRepository(PatientContractItem).insert(items.map((item) => ({ ...item, contractId: id })));
        patch.totalAmount = totalOf(items);
      }
      if (Object.keys(patch).length) await manager.getRepository(PatientContract).update(id, patch);
      const after = await this.snapshot(manager, { ...contract, ...patch });
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.CONTRACTS,
          entity: 'PatientContract',
          entityId: id,
          ...diffObjects(before, after),
          description: `Contract ${contract.contractNumber} updated`,
          meta,
        },
        manager,
      );
    });
    return this.findOne(id, scope);
  }

  /** Signed → ACTIVE: creates the contract's payment (+ items mirroring the lines) and takes an optional first payment. */
  async activate(id: string, dto: ActivateContractDto, user: AuthUser, meta: RequestMeta): Promise<ContractView> {
    const scope = paymentScopeOf(user);
    await this.assertInScope(id, scope);
    const payment = await this.dataSource.transaction(async (manager) => {
      const contract = await lockContract(manager, id);
      asHttp(() => nextContractStatus(ContractCommand.ACTIVATE, contract.status));
      const tz = await this.settings.getTimezone();
      if (contract.validUntil && contract.validUntil < dateInTz(tz)) {
        throw new ConflictException({ code: 'CONTRACT_EXPIRED', message: `Contract expired on ${contract.validUntil}` });
      }
      // the payer may have expired or the patient may have left its list since the draft (spec §6.7)
      await this.resolvePayer(manager, contract.payerContractId, contract.patientId);
      const items = await manager
        .getRepository(PatientContractItem)
        .find({ where: { contractId: id }, relations: { service: true }, order: { serviceCode: 'ASC' } });
      if (!items.length) throw new BadRequestException('Contract has no services');

      const state = computePaymentState({ totalAmount: contract.totalAmount, paidAmount: 0, refundedAmount: 0 });
      const paymentRepo = manager.getRepository(Payment);
      const created = await paymentRepo.save(
        paymentRepo.create({
          receiptNumber: await this.payments.nextReceiptNumber(manager, tz),
          idempotencyKey: null,
          patientId: contract.patientId,
          totalAmount: contract.totalAmount,
          paidAmount: 0,
          refundedAmount: 0,
          remainingAmount: state.remainingAmount,
          status: state.status,
          method: PaymentMethod.CONTRACT,
          contractId: contract.payerContractId,
          patientContractId: contract.id,
          note: `Shartnoma ${contract.contractNumber}`,
          createdById: user.id,
        }),
      );
      const paymentItemRepo = manager.getRepository(PaymentItem);
      for (const item of items) {
        const paymentItem = await paymentItemRepo.save(
          paymentItemRepo.create({
            paymentId: created.id,
            serviceId: item.serviceId,
            serviceName: item.serviceName,
            serviceCode: item.serviceCode,
            departmentId: item.service!.departmentId,
            doctorId: item.doctorId,
            price: item.priceAtMoment,
            quantity: item.quantity,
            amount: roundMoney(item.priceAtMoment * item.quantity),
          }),
        );
        await manager.getRepository(PatientContractItem).update(item.id, { paymentItemId: paymentItem.id });
      }
      await manager.getRepository(PatientContract).update(id, { status: PatientContractStatus.ACTIVE, activatedAt: new Date() });
      if (dto.initialPayment) await this.payments.applyPayment(manager, created, dto.initialPayment, user.id);
      await syncContractState(manager, id);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.CONTRACTS,
          entity: 'PatientContract',
          entityId: id,
          oldValue: { status: contract.status },
          newValue: { status: PatientContractStatus.ACTIVE, receiptNumber: created.receiptNumber, initialPayment: dto.initialPayment ?? null },
          description: `Contract ${contract.contractNumber} activated (${created.receiptNumber})`,
          meta,
        },
        manager,
      );
      if (dto.initialPayment) {
        const amount = roundMoney(dto.initialPayment.amount);
        await this.audit.log(
          {
            userId: user.id,
            action: AuditAction.PAYMENT,
            module: AUDIT_MODULES.CONTRACTS,
            entity: 'PatientContract',
            entityId: id,
            newValue: { amount, method: dto.initialPayment.method, paidAmount: netPaidOf(created), paymentStatus: created.status },
            description: `Contract ${contract.contractNumber}: payment ${amount} (${dto.initialPayment.method})`,
            meta,
          },
          manager,
        );
      }
      return created;
    });
    this.realtime.paymentUpdated({ id: payment.id, status: payment.status });
    return this.findOne(id, scope);
  }

  /**
   * DRAFT → CANCELLED (PAYMENTS_CREATE). ACTIVE → CANCELLED (PAYMENTS_EDIT): open tickets are cancelled (units return),
   * the bill shrinks to the value of what was actually used; overpaid money is refunded separately.
   */
  async cancel(id: string, dto: CancelContractDto, user: AuthUser, meta: RequestMeta): Promise<ContractView> {
    const scope = paymentScopeOf(user);
    await this.assertInScope(id, scope);
    const { tickets, payment } = await this.dataSource.transaction(async (manager) => {
      const contract = await lockContract(manager, id);
      // Draft → PAYMENTS_CREATE, active → PAYMENTS_EDIT (spec §3.5); the guard let in holders of either
      const needed = contract.status === PatientContractStatus.ACTIVE ? 'PAYMENTS_EDIT' : 'PAYMENTS_CREATE';
      if (!hasAnyPermission(user, [needed])) {
        throw new ForbiddenException(`Cancelling a ${contract.status.toLowerCase()} contract needs ${needed}`);
      }
      asHttp(() => nextContractStatus(ContractCommand.CANCEL, contract.status));
      let cancelled: QueueTicket[] = [];
      let payment: Payment | null = null;
      let billing: Record<string, unknown> = {};
      if (contract.status === PatientContractStatus.ACTIVE) {
        payment = await lockContractPayment(manager, id);
        // Lock open tickets (contract → payment → tickets); an IN_PROGRESS visit blocks cancel so the bill stays = used value
        const openTickets = await manager
          .getRepository(QueueTicket)
          .createQueryBuilder('t')
          .setLock('pessimistic_write')
          .where('t.paymentId = :paymentId AND t.status IN (:...statuses)', {
            paymentId: payment.id,
            statuses: [QueueStatus.WAITING, QueueStatus.CALLED, QueueStatus.SKIPPED, QueueStatus.IN_PROGRESS],
          })
          .orderBy('t.id', 'ASC')
          .getMany();
        if (openTickets.some((t) => t.status === QueueStatus.IN_PROGRESS)) {
          throw new ConflictException({
            code: 'CONTRACT_VISIT_IN_PROGRESS',
            message: 'A visit of this contract is in progress — complete or cancel it before cancelling the contract',
          });
        }
        cancelled = await this.queues.cancelTicketsOfPayment(
          manager,
          payment.id,
          [QueueStatus.WAITING, QueueStatus.CALLED, QueueStatus.SKIPPED],
          `Contract cancelled: ${dto.reason}`,
        );
        const items = await manager.getRepository(PatientContractItem).find({ where: { contractId: id } });
        const consumed = consumedValue(items.map(toUsageItem));
        const state = computePaymentState({
          totalAmount: consumed,
          paidAmount: payment.paidAmount,
          refundedAmount: payment.refundedAmount,
          cancelled: netPaidOf(payment) <= 0 && consumed <= 0,
        });
        billing = { billableBefore: payment.totalAmount, billableAfter: consumed };
        await manager.getRepository(Payment).update(payment.id, {
          totalAmount: consumed,
          remainingAmount: state.remainingAmount,
          status: state.status,
          cancelReason: `Contract cancelled: ${dto.reason}`,
        });
        Object.assign(payment, { totalAmount: consumed }, state);
      }
      await manager
        .getRepository(PatientContract)
        .update(id, { status: PatientContractStatus.CANCELLED, cancelReason: dto.reason, cancelledAt: new Date() });
      if (payment) await syncContractState(manager, id);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.CANCEL,
          module: AUDIT_MODULES.CONTRACTS,
          entity: 'PatientContract',
          entityId: id,
          oldValue: { status: contract.status },
          newValue: { status: PatientContractStatus.CANCELLED, reason: dto.reason, cancelledTickets: cancelled.map((t) => t.ticketNumber), ...billing },
          description: `Contract ${contract.contractNumber} cancelled: ${dto.reason}`,
          meta,
        },
        manager,
      );
      return { tickets: cancelled, payment };
    });
    this.queues.emitUpdated(tickets);
    if (payment) this.realtime.paymentUpdated({ id: payment.id, status: payment.status });
    return this.findOne(id, scope);
  }

  /** Public check behind the QR code. Drafts are not official documents yet, so they are "not found". */
  async verify(token: string): Promise<ContractVerification> {
    if (!VERIFY_TOKEN.test(token)) throw new NotFoundException('Contract not found');
    const contract = await this.dataSource
      .getRepository(PatientContract)
      .findOne({ where: { verificationToken: token }, relations: { patient: true } });
    if (!contract || contract.status === PatientContractStatus.DRAFT) throw new NotFoundException('Contract not found');
    const s = await this.settings.getAll();
    return {
      contractNumber: contract.contractNumber,
      issuedAt: (contract.activatedAt ?? contract.createdAt).toISOString(),
      validUntil: contract.validUntil,
      status: contract.status,
      patientInitials: patientInitials(contract.patient?.firstName, contract.patient?.lastName),
      clinic: { name: s.hospitalName, logo: s.logo, stamp: s.stamp },
    };
  }

  private baseQuery(manager: EntityManager = this.dataSource.manager): SelectQueryBuilder<PatientContract> {
    return manager
      .getRepository(PatientContract)
      .createQueryBuilder('c')
      .leftJoin('c.patient', 'p')
      .addSelect(PATIENT_FIELDS)
      .leftJoinAndSelect('c.items', 'i')
      .leftJoinAndSelect('i.doctor', 'doc')
      .leftJoin('doc.user', 'du')
      .addSelect(['du.id', 'du.firstName', 'du.lastName'])
      .leftJoinAndSelect('c.payerContract', 'pc')
      .leftJoin('c.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName']);
  }

  /** Validates the lines against the catalogue and snapshots names and prices. */
  private async buildItems(manager: EntityManager, inputs: ContractItemInputDto[]): Promise<ItemDraft[]> {
    const serviceIds = inputs.map((i) => i.serviceId);
    if (new Set(serviceIds).size !== serviceIds.length) throw new BadRequestException('A service can appear only once in a contract');
    const services = await manager.getRepository(MedicalService).find({ where: { id: In(serviceIds) }, relations: { department: true } });
    const withDoctor = inputs.filter((i): i is ContractItemInputDto & { doctorId: string } => Boolean(i.doctorId));
    if (withDoctor.length) {
      await resolveServiceDoctorPairs(
        manager,
        withDoctor.map((i) => ({ serviceId: i.serviceId, doctorId: i.doctorId })),
        { requireActiveService: true, requireAvailableDoctor: false },
      );
    }
    return inputs.map((input) => {
      const service = services.find((s) => s.id === input.serviceId);
      if (!service) throw new BadRequestException(`Service ${input.serviceId} not found`);
      if (!service.isActive || !service.department?.isActive) throw new BadRequestException(`Service "${service.name}" is not active`);
      if (service.unit && service.unit !== 'DONA') throw new BadRequestException(`Service "${service.name}" is priced per ${service.unit} and cannot be added to a patient contract`);
      const price = roundMoney(input.price ?? service.price);
      if (price > service.price) {
        throw new BadRequestException(`Price of "${service.name}" cannot exceed the catalogue price (${service.price})`);
      }
      return {
        serviceId: service.id,
        doctorId: input.doctorId ?? null,
        serviceName: service.name,
        serviceCode: service.code,
        quantity: input.quantity,
        catalogPrice: service.price,
        priceAtMoment: price,
        usedQuantity: 0,
        paymentItemId: null,
      };
    });
  }

  private assertValidUntil(validUntil: string | null | undefined, tz: string): void {
    if (validUntil && validUntil.slice(0, 10) < dateInTz(tz)) throw new BadRequestException('validUntil cannot be in the past');
  }

  /** Corporate payer: an organization contract usable for this patient — same rule as checkout (spec §6.7); never created here. */
  private async resolvePayer(manager: EntityManager, payerContractId: string | null | undefined, patientId: string): Promise<string | null> {
    if (!payerContractId) return null;
    return (await this.orgContracts.assertContractUsable(manager, payerContractId, patientId)).id;
  }

  private async snapshot(manager: EntityManager, c: Snapshotable): Promise<Record<string, unknown>> {
    const items = await manager.getRepository(PatientContractItem).find({ where: { contractId: c.id }, order: { serviceCode: 'ASC' } });
    return {
      diagnosis: c.diagnosis,
      allowCredit: c.allowCredit,
      validUntil: c.validUntil,
      paymentTerms: c.paymentTerms,
      payerContractId: c.payerContractId,
      totalAmount: c.totalAmount,
      items: items.map(
        (i) => `${i.serviceCode} ×${i.quantity} @ ${i.priceAtMoment}${i.priceAtMoment < i.catalogPrice ? ` (catalogue ${i.catalogPrice})` : ''}`,
      ),
    };
  }
}
