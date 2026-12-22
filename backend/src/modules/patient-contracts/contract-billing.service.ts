import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditAction, PatientContractStatus } from '../../common/constants/enums';
import { paymentScopeOf } from '../../common/permissions/payment-scope';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { roundMoney } from '../../common/utils/money.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { PaymentsService } from '../payments/payments.service';
import { RealtimeService } from '../realtime/realtime.service';
import { lockContract, lockContractPayment, netPaidOf, syncContractState, toUsageItem } from './contract-state';
import { ContractView } from './contract.presenter';
import { consumedValue, contractRefundable } from './domain/contract-rules';
import { ContractPaymentDto, RefundContractDto } from './dto/contract-payment.dto';
import { PatientContractItem } from './entities/patient-contract-item.entity';
import { PatientContractsService } from './patient-contracts.service';

/** Money movements of a contract — always through its linked payment so revenue reports stay correct. */
@Injectable()
export class ContractBillingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly contracts: PatientContractsService,
    private readonly payments: PaymentsService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
  ) {}

  async pay(id: string, dto: ContractPaymentDto, user: AuthUser, meta: RequestMeta): Promise<ContractView> {
    const scope = paymentScopeOf(user);
    await this.contracts.assertInScope(id, scope);
    const payment = await this.dataSource.transaction(async (manager) => {
      const contract = await lockContract(manager, id);
      const payment = await lockContractPayment(manager, id);
      const owesForUsedServices = contract.status === PatientContractStatus.CANCELLED && payment.remainingAmount > 0;
      if (contract.status !== PatientContractStatus.ACTIVE && !owesForUsedServices) {
        throw new ConflictException({ code: 'CONTRACT_NOT_ACTIVE', message: `Contract is ${contract.status}` });
      }
      const before = { paidAmount: contract.paidAmount, paymentStatus: contract.paymentStatus };
      await this.payments.applyPayment(manager, payment, dto, user.id);
      await syncContractState(manager, id);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.PAYMENT,
          module: AUDIT_MODULES.CONTRACTS,
          entity: 'PatientContract',
          entityId: id,
          oldValue: before,
          newValue: { amount: roundMoney(dto.amount), method: dto.method, paidAmount: netPaidOf(payment), paymentStatus: payment.status },
          description: `Contract ${contract.contractNumber}: payment ${roundMoney(dto.amount)} (${dto.method})`,
          meta,
        },
        manager,
      );
      return payment;
    });
    this.realtime.paymentUpdated({ id: payment.id, status: payment.status });
    return this.contracts.findOne(id, scope);
  }

  /** Returns money paid beyond the value of the services already used — only after the contract is cancelled. */
  async refund(id: string, dto: RefundContractDto, user: AuthUser, meta: RequestMeta): Promise<ContractView> {
    const scope = paymentScopeOf(user);
    await this.contracts.assertInScope(id, scope);
    const payment = await this.dataSource.transaction(async (manager) => {
      const contract = await lockContract(manager, id);
      if (contract.status !== PatientContractStatus.CANCELLED) {
        throw new ConflictException({ code: 'CONTRACT_INVALID_STATUS', message: 'Only a cancelled contract can be refunded' });
      }
      const payment = await lockContractPayment(manager, id);
      const items = await manager.getRepository(PatientContractItem).find({ where: { contractId: id } });
      const refundable = contractRefundable(netPaidOf(payment), consumedValue(items.map(toUsageItem)));
      if (refundable <= 0) throw new ConflictException('Nothing to refund: the money covers services already used');
      const amount = roundMoney(dto.amount ?? refundable);
      if (amount > refundable) throw new BadRequestException(`Refund exceeds refundable amount (${refundable})`);
      const before = { paidAmount: contract.paidAmount };
      await this.payments.applyRefund(manager, payment, { amount, reason: dto.reason, method: dto.method }, user.id);
      await syncContractState(manager, id);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.REFUND,
          module: AUDIT_MODULES.CONTRACTS,
          entity: 'PatientContract',
          entityId: id,
          oldValue: before,
          newValue: { amount, method: dto.method, reason: dto.reason, paidAmount: netPaidOf(payment) },
          description: `Contract ${contract.contractNumber}: refund ${amount} (${dto.method}) — ${dto.reason}`,
          meta,
        },
        manager,
      );
      return payment;
    });
    this.realtime.paymentUpdated({ id: payment.id, status: payment.status });
    return this.contracts.findOne(id, scope);
  }
}
