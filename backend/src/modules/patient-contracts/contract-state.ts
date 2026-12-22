import { ConflictException, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { ContractPaymentStatus, PatientContractStatus, PaymentStatus } from '../../common/constants/enums';
import { roundMoney } from '../../common/utils/money.util';
import { Payment } from '../payments/entities/payment.entity';
import {
  ContractCommand,
  contractPaymentStatus,
  ContractRuleError,
  InvalidContractTransitionError,
  isFulfilled,
  nextContractStatus,
  UsageItem,
} from './domain/contract-rules';
import { PatientContractItem } from './entities/patient-contract-item.entity';
import { PatientContract } from './entities/patient-contract.entity';

export const toUsageItem = (item: PatientContractItem): UsageItem => ({
  quantity: item.quantity,
  usedQuantity: item.usedQuantity,
  price: item.priceAtMoment,
  name: item.serviceName,
});

/** Runs a domain rule and turns its errors into HTTP 409 with a machine-readable `code`. */
export const asHttp = <T>(fn: () => T): T => {
  try {
    return fn();
  } catch (error) {
    if (error instanceof InvalidContractTransitionError) {
      throw new ConflictException({ code: 'CONTRACT_INVALID_STATUS', message: error.message });
    }
    if (error instanceof ContractRuleError) {
      throw new ConflictException({ code: error.code, message: error.message, details: error.details });
    }
    throw error;
  }
};

export const lockContract = async (manager: EntityManager, id: string): Promise<PatientContract> => {
  const contract = await manager.getRepository(PatientContract).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
  if (!contract) throw new NotFoundException('Contract not found');
  return contract;
};

/** Locks the payment that bills the contract (always after the contract row — fixed lock order). */
export const lockContractPayment = async (manager: EntityManager, contractId: string): Promise<Payment> => {
  const payment = await manager
    .getRepository(Payment)
    .findOne({ where: { patientContractId: contractId }, lock: { mode: 'pessimistic_write' } });
  if (!payment) throw new ConflictException({ code: 'CONTRACT_INVALID_STATUS', message: 'Contract is not activated yet' });
  return payment;
};

export const netPaidOf = (payment: Pick<Payment, 'paidAmount' | 'refundedAmount'>): number =>
  roundMoney(payment.paidAmount - payment.refundedAmount);

/** Mirrors paid amount / payment status from the linked payment and completes a fulfilled ACTIVE contract. */
export const syncContractState = async (manager: EntityManager, contractId: string): Promise<void> => {
  const repo = manager.getRepository(PatientContract);
  const contract = await repo.findOneOrFail({ where: { id: contractId } });
  const payment = await manager.getRepository(Payment).findOne({ where: { patientContractId: contractId } });
  if (!payment) return;
  // Lock order: contract -> payment -> contract items (by id), so a concurrent unit release cannot be missed.
  const items = await manager
    .getRepository(PatientContractItem)
    .find({ where: { contractId }, order: { id: 'ASC' }, lock: { mode: 'pessimistic_write' } });
  const netPaid = netPaidOf(payment);
  const patch: Partial<PatientContract> = {
    paidAmount: netPaid,
    paymentStatus:
      payment.status === PaymentStatus.CANCELLED ? ContractPaymentStatus.UNPAID : contractPaymentStatus(netPaid, payment.totalAmount),
  };
  if (contract.status === PatientContractStatus.ACTIVE && isFulfilled(items.map(toUsageItem), netPaid, payment.totalAmount)) {
    patch.status = nextContractStatus(ContractCommand.COMPLETE, contract.status);
    patch.completedAt = new Date();
  }
  await repo.update(contractId, patch);
};
