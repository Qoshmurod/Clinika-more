import { ContractPaymentStatus, PatientContractStatus } from '../../../common/constants/enums';
import { roundMoney } from '../../../common/utils/money.util';

/** Commands that move a patient contract between statuses (COMPLETE / REOPEN are system driven). */
export enum ContractCommand {
  UPDATE = 'UPDATE',
  ACTIVATE = 'ACTIVATE',
  CANCEL = 'CANCEL',
  COMPLETE = 'COMPLETE',
  REOPEN = 'REOPEN',
}

const { DRAFT, ACTIVE, COMPLETED, CANCELLED } = PatientContractStatus;

const TRANSITIONS: Record<ContractCommand, Partial<Record<PatientContractStatus, PatientContractStatus>>> = {
  [ContractCommand.UPDATE]: { [DRAFT]: DRAFT },
  [ContractCommand.ACTIVATE]: { [DRAFT]: ACTIVE },
  [ContractCommand.CANCEL]: { [DRAFT]: CANCELLED, [ACTIVE]: CANCELLED },
  [ContractCommand.COMPLETE]: { [ACTIVE]: COMPLETED },
  [ContractCommand.REOPEN]: { [COMPLETED]: ACTIVE },
};

export class InvalidContractTransitionError extends Error {
  constructor(
    readonly command: ContractCommand,
    readonly from: PatientContractStatus,
  ) {
    super(`Cannot ${command.toLowerCase()} a contract in status ${from}`);
    this.name = 'InvalidContractTransitionError';
  }
}

export const nextContractStatus = (command: ContractCommand, from: PatientContractStatus): PatientContractStatus => {
  const to = TRANSITIONS[command][from];
  if (!to) throw new InvalidContractTransitionError(command, from);
  return to;
};

/** One contract line as seen by the money / usage rules; `price` is the contract price of one unit. */
export interface UsageItem {
  quantity: number;
  usedQuantity: number;
  price: number;
  name?: string;
}

export type ContractRuleCode = 'CONTRACT_NOT_ACTIVE' | 'CONTRACT_EXPIRED' | 'QUANTITY_EXHAUSTED' | 'INSUFFICIENT_PREPAYMENT';

export class ContractRuleError extends Error {
  constructor(
    readonly code: ContractRuleCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ContractRuleError';
  }
}

/** Value of the units already used (tickets issued and not cancelled). */
export const consumedValue = (items: UsageItem[]): number =>
  roundMoney(items.reduce((acc, i) => acc + roundMoney(i.usedQuantity * i.price), 0));

export const contractPaymentStatus = (netPaid: number, billable: number): ContractPaymentStatus => {
  const paid = roundMoney(netPaid);
  if (paid <= 0) return ContractPaymentStatus.UNPAID;
  return paid >= roundMoney(billable) ? ContractPaymentStatus.PAID : ContractPaymentStatus.PARTIAL;
};

export interface UseCheckInput {
  status: PatientContractStatus;
  /** Inclusive YYYY-MM-DD, or null for no expiry. */
  validUntil: string | null;
  /** YYYY-MM-DD in the clinic timezone. */
  today: string;
  allowCredit: boolean;
  netPaid: number;
  /** Every line of the contract (for the value already used). */
  items: UsageItem[];
  /** Lines being used now — each consumes one unit. */
  selected: UsageItem[];
}

export const assertCanUse = (input: UseCheckInput): void => {
  if (input.status !== ACTIVE) throw new ContractRuleError('CONTRACT_NOT_ACTIVE', `Contract is ${input.status}`);
  if (input.validUntil && input.today > input.validUntil) {
    throw new ContractRuleError('CONTRACT_EXPIRED', `Contract expired on ${input.validUntil}`);
  }
  const exhausted = input.selected.find((i) => i.usedQuantity + 1 > i.quantity);
  if (exhausted) throw new ContractRuleError('QUANTITY_EXHAUSTED', `"${exhausted.name ?? 'Service'}" has no units left`);
  if (input.allowCredit) return;
  const needed = roundMoney(consumedValue(input.items) + input.selected.reduce((acc, i) => acc + i.price, 0));
  const shortfall = roundMoney(needed - roundMoney(input.netPaid));
  if (shortfall > 0) {
    throw new ContractRuleError('INSUFFICIENT_PREPAYMENT', `Prepayment is not enough: ${shortfall} more is required`, { shortfall });
  }
};

export const isFulfilled = (items: UsageItem[], netPaid: number, billable: number): boolean =>
  items.length > 0 && items.every((i) => i.usedQuantity >= i.quantity) && roundMoney(netPaid) >= roundMoney(billable);

/** Money that may be returned: whatever was paid beyond the value of the services already used. */
export const contractRefundable = (netPaid: number, consumed: number): number => Math.max(0, roundMoney(netPaid - consumed));

const initial = (value: string | null | undefined): string => {
  const first = Array.from((value ?? '').trim())[0];
  return first ? `${first.toUpperCase()}.` : '';
};

/** "Sardor", "Karimov" → "S. K." — the public verification page shows initials only. */
export const patientInitials = (firstName?: string | null, lastName?: string | null): string =>
  [initial(firstName), initial(lastName)].filter(Boolean).join(' ');

export const formatContractNumber = (year: number, sequence: number): string => `IS-${year}/${String(sequence).padStart(4, '0')}`;
