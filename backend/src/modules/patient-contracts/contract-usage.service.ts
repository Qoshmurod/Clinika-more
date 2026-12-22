import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuditAction, PatientContractStatus } from '../../common/constants/enums';
import { paymentScopeOf } from '../../common/permissions/payment-scope';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { isUniqueViolation } from '../../common/utils/pg-error.util';
import { dateInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { resolveServiceDoctorPairs } from '../doctors/doctor-assignment';
import { QueueTicket } from '../queues/entities/queue-ticket.entity';
import { presentTicket, ticketQuery } from '../queues/queue.presenter';
import { QueuesService, TicketGroup } from '../queues/queues.service';
import { SettingsService } from '../settings/settings.service';
import { asHttp, lockContract, lockContractPayment, netPaidOf, syncContractState, toUsageItem } from './contract-state';
import { ContractView } from './contract.presenter';
import { assertCanUse, ContractRuleError } from './domain/contract-rules';
import { ContractUseDto } from './dto/contract-use.dto';
import { PatientContractItem } from './entities/patient-contract-item.entity';
import { PatientContractUsage } from './entities/patient-contract-usage.entity';
import { PatientContractsService } from './patient-contracts.service';

export interface ContractUseResult {
  contract: ContractView;
  tickets: QueueTicket[];
}

const USAGE_KEY_CONSTRAINT = 'uq_patient_contract_usages_key';

/** Issues queue tickets for contract services — no new payment; idempotent by `idempotencyKey`. */
@Injectable()
export class ContractUsageService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly contracts: PatientContractsService,
    private readonly queues: QueuesService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  async use(id: string, dto: ContractUseDto, user: AuthUser, meta: RequestMeta): Promise<ContractUseResult> {
    await this.contracts.assertInScope(id, paymentScopeOf(user));
    const existing = await this.findUsage(dto.idempotencyKey);
    if (existing) return this.replay(existing, id);
    let usageId: string;
    try {
      usageId = await this.dataSource.transaction('READ COMMITTED', (manager) => this.execute(manager, id, dto, user, meta));
    } catch (error) {
      if (isUniqueViolation(error, USAGE_KEY_CONSTRAINT)) {
        const winner = await this.findUsage(dto.idempotencyKey);
        if (winner) return this.replay(winner, id);
      }
      throw error;
    }
    const result = await this.result(usageId, id);
    this.queues.emitUpdated(result.tickets);
    return result;
  }

  private async execute(manager: EntityManager, id: string, dto: ContractUseDto, user: AuthUser, meta: RequestMeta): Promise<string> {
    const contract = await lockContract(manager, id);
    // A concurrent retry with the same key waits on the contract lock; replay the winner's usage instead of failing the rules.
    const replay = await manager.getRepository(PatientContractUsage).findOne({ where: { idempotencyKey: dto.idempotencyKey } });
    if (replay) {
      if (replay.contractId !== id) throw new ConflictException('idempotencyKey was already used for another contract');
      return replay.id;
    }
    // Lock order: contract -> payment -> contract items (by id); non-ACTIVE contracts never take item locks.
    asHttp(() => {
      if (contract.status !== PatientContractStatus.ACTIVE) throw new ContractRuleError('CONTRACT_NOT_ACTIVE', `Contract is ${contract.status}`);
    });
    const payment = await lockContractPayment(manager, id);
    const items = await manager
      .getRepository(PatientContractItem)
      .find({ where: { contractId: id }, order: { id: 'ASC' }, lock: { mode: 'pessimistic_write' } });
    const byId = new Map(items.map((i) => [i.id, i]));
    const ids = dto.items.map((i) => i.contractItemId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Each contract line can be used once per request');
    const selected = dto.items.map((input) => {
      const item = byId.get(input.contractItemId);
      if (!item) throw new NotFoundException(`Contract item ${input.contractItemId} not found`);
      return { item, doctorId: input.doctorId };
    });
    const tz = await this.settings.getTimezone();
    const today = dateInTz(tz);
    asHttp(() =>
      assertCanUse({
        status: contract.status,
        validUntil: contract.validUntil,
        today,
        allowCredit: contract.allowCredit,
        netPaid: netPaidOf(payment),
        items: items.map(toUsageItem),
        selected: selected.map((s) => toUsageItem(s.item)),
      }),
    );
    // Paid contract services stay usable even if switched off in the catalogue; the doctor must be working now.
    const pairs = await resolveServiceDoctorPairs(
      manager,
      selected.map((s) => ({ serviceId: s.item.serviceId, doctorId: s.doctorId })),
      { requireActiveService: false },
    );
    const usage = await manager
      .getRepository(PatientContractUsage)
      .save({ contractId: id, idempotencyKey: dto.idempotencyKey, createdById: user.id });

    const byDoctor = new Map<string, TicketGroup>();
    pairs.forEach((pair, idx) => {
      const { item } = selected[idx];
      const group = byDoctor.get(pair.doctor.id) ?? { doctor: pair.doctor, lines: [] };
      group.lines.push({ service: pair.service, serviceName: item.serviceName, paymentItemId: item.paymentItemId, contractItemId: item.id });
      byDoctor.set(pair.doctor.id, group);
    });
    const tickets = await this.queues.issueTickets(manager, {
      patientId: contract.patientId,
      paymentId: payment.id,
      createdById: user.id,
      queueDate: today,
      groups: [...byDoctor.values()],
      contractUsageId: usage.id,
    });
    await manager
      .createQueryBuilder()
      .update(PatientContractItem)
      .set({ usedQuantity: () => 'used_quantity + 1' })
      .whereInIds(ids)
      .execute();
    await syncContractState(manager, id);
    await this.audit.log(
      {
        userId: user.id,
        action: AuditAction.UPDATE,
        module: AUDIT_MODULES.CONTRACTS,
        entity: 'PatientContract',
        entityId: id,
        newValue: { used: selected.map((s) => s.item.serviceCode), tickets: tickets.map((t) => t.ticketNumber) },
        description: `Contract ${contract.contractNumber}: tickets ${tickets.map((t) => t.ticketNumber).join(', ')}`,
        meta,
      },
      manager,
    );
    return usage.id;
  }

  private findUsage(key: string): Promise<PatientContractUsage | null> {
    return this.dataSource.getRepository(PatientContractUsage).findOne({ where: { idempotencyKey: key } });
  }

  private replay(usage: PatientContractUsage, contractId: string): Promise<ContractUseResult> {
    if (usage.contractId !== contractId) throw new ConflictException('idempotencyKey was already used for another contract');
    return this.result(usage.id, contractId);
  }

  private async result(usageId: string, contractId: string): Promise<ContractUseResult> {
    const tickets = await ticketQuery(this.dataSource.manager)
      .where('t.contractUsageId = :usageId', { usageId })
      .orderBy('t.createdAt', 'ASC')
      .getMany();
    return { contract: await this.contracts.findOne(contractId), tickets: tickets.map(presentTicket) };
  }
}
