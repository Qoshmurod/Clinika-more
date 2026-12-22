import { ContractPaymentStatus, PatientContractStatus } from '../../../common/constants/enums';
import {
  assertCanUse,
  consumedValue,
  ContractCommand,
  contractPaymentStatus,
  contractRefundable,
  ContractRuleError,
  formatContractNumber,
  InvalidContractTransitionError,
  isFulfilled,
  nextContractStatus,
  patientInitials,
  UseCheckInput,
} from './contract-rules';

const { DRAFT, ACTIVE, COMPLETED, CANCELLED } = PatientContractStatus;

describe('contract state machine', () => {
  it.each([
    [ContractCommand.UPDATE, DRAFT, DRAFT],
    [ContractCommand.ACTIVATE, DRAFT, ACTIVE],
    [ContractCommand.CANCEL, DRAFT, CANCELLED],
    [ContractCommand.CANCEL, ACTIVE, CANCELLED],
    [ContractCommand.COMPLETE, ACTIVE, COMPLETED],
    [ContractCommand.REOPEN, COMPLETED, ACTIVE],
  ])('%s: %s → %s', (command, from, to) => {
    expect(nextContractStatus(command, from)).toBe(to);
  });

  it.each([
    [ContractCommand.UPDATE, ACTIVE],
    [ContractCommand.ACTIVATE, ACTIVE],
    [ContractCommand.ACTIVATE, CANCELLED],
    [ContractCommand.CANCEL, COMPLETED],
    [ContractCommand.CANCEL, CANCELLED],
    [ContractCommand.COMPLETE, DRAFT],
    [ContractCommand.REOPEN, ACTIVE],
  ])('rejects %s from %s', (command, from) => {
    expect(() => nextContractStatus(command, from)).toThrow(InvalidContractTransitionError);
  });
});

describe('consumedValue', () => {
  it('sums used units × price without float drift', () => {
    const items = [
      { quantity: 3, usedQuantity: 3, price: 33333.33 },
      { quantity: 2, usedQuantity: 1, price: 0.01 },
    ];
    expect(consumedValue(items)).toBe(100000);
  });

  it('is 0 when nothing was used', () => {
    expect(consumedValue([{ quantity: 5, usedQuantity: 0, price: 1000 }])).toBe(0);
  });
});

describe('contractPaymentStatus', () => {
  it.each([
    [0, 1000, ContractPaymentStatus.UNPAID],
    [1, 1000, ContractPaymentStatus.PARTIAL],
    [999.99, 1000, ContractPaymentStatus.PARTIAL],
    [1000, 1000, ContractPaymentStatus.PAID],
    [0, 0, ContractPaymentStatus.UNPAID],
  ])('netPaid %p of %p → %s', (paid, billable, status) => {
    expect(contractPaymentStatus(paid, billable)).toBe(status);
  });
});

describe('assertCanUse', () => {
  const ekg = { quantity: 3, usedQuantity: 1, price: 30000, name: 'EKG' };
  const echo = { quantity: 1, usedQuantity: 0, price: 40000, name: 'ECHO' };
  const base = (over: Partial<UseCheckInput> = {}): UseCheckInput => ({
    status: ACTIVE,
    validUntil: null,
    today: '2026-10-15',
    allowCredit: false,
    netPaid: 100000,
    items: [ekg, echo],
    selected: [ekg],
    ...over,
  });
  const codeOf = (input: UseCheckInput): string | null => {
    try {
      assertCanUse(input);
      return null;
    } catch (error) {
      return (error as ContractRuleError).code;
    }
  };

  it('passes when active, in date, in stock and covered', () => {
    expect(codeOf(base())).toBeNull();
  });

  it('rejects a contract that is not active', () => {
    expect(codeOf(base({ status: DRAFT }))).toBe('CONTRACT_NOT_ACTIVE');
    expect(codeOf(base({ status: COMPLETED }))).toBe('CONTRACT_NOT_ACTIVE');
    expect(codeOf(base({ status: CANCELLED }))).toBe('CONTRACT_NOT_ACTIVE');
  });

  it('accepts the last valid day and rejects the day after', () => {
    expect(codeOf(base({ validUntil: '2026-10-15' }))).toBeNull();
    expect(codeOf(base({ validUntil: '2026-10-14' }))).toBe('CONTRACT_EXPIRED');
  });

  it('rejects an exhausted line', () => {
    const usedUp = { quantity: 1, usedQuantity: 1, price: 40000, name: 'ECHO' };
    expect(codeOf(base({ selected: [usedUp] }))).toBe('QUANTITY_EXHAUSTED');
  });

  it('allows using exactly up to the prepaid amount and not a tiyin more', () => {
    // already used 30 000 + this unit 30 000 = 60 000
    expect(codeOf(base({ netPaid: 60000 }))).toBeNull();
    expect(codeOf(base({ netPaid: 59999.99 }))).toBe('INSUFFICIENT_PREPAYMENT');
  });

  it('reports the shortfall', () => {
    let error: ContractRuleError | undefined;
    try {
      assertCanUse(base({ netPaid: 50000 }));
    } catch (e) {
      error = e as ContractRuleError;
    }
    expect(error?.details).toEqual({ shortfall: 10000 });
  });

  it('counts every selected line against the prepayment', () => {
    // 30 000 used + 30 000 + 40 000 = 100 000
    expect(codeOf(base({ selected: [ekg, echo], netPaid: 99999 }))).toBe('INSUFFICIENT_PREPAYMENT');
    expect(codeOf(base({ selected: [ekg, echo], netPaid: 100000 }))).toBeNull();
  });

  it('ignores the prepayment when credit is allowed', () => {
    expect(codeOf(base({ allowCredit: true, netPaid: 0 }))).toBeNull();
  });
});

describe('isFulfilled', () => {
  const all = [
    { quantity: 2, usedQuantity: 2, price: 10 },
    { quantity: 1, usedQuantity: 1, price: 5 },
  ];

  it('needs every unit used and the bill paid', () => {
    expect(isFulfilled(all, 25, 25)).toBe(true);
    expect(isFulfilled(all, 24.99, 25)).toBe(false);
    expect(isFulfilled([{ quantity: 2, usedQuantity: 1, price: 10 }], 20, 20)).toBe(false);
  });

  it('is false for a contract without lines', () => {
    expect(isFulfilled([], 0, 0)).toBe(false);
  });
});

describe('contractRefundable', () => {
  it('returns what was paid beyond the used value', () => {
    expect(contractRefundable(100000, 30000)).toBe(70000);
  });

  it('never goes negative (credit contracts)', () => {
    expect(contractRefundable(10000, 30000)).toBe(0);
  });
});

describe('patientInitials', () => {
  it.each([
    ['Sardor', 'Karimov', 'S. K.'],
    ['  dilnoza ', 'karimova', 'D. K.'],
    ['O‘tkir', 'Ergashev', 'O. E.'],
    ['Шахноза', 'Юсупова', 'Ш. Ю.'],
    ['Ali', '', 'A.'],
    [null, undefined, ''],
  ])('%p %p → %p', (first, last, expected) => {
    expect(patientInitials(first, last)).toBe(expected);
  });
});

describe('formatContractNumber', () => {
  it('pads the yearly sequence to four digits', () => {
    expect(formatContractNumber(2026, 1)).toBe('IS-2026/0001');
    expect(formatContractNumber(2026, 12345)).toBe('IS-2026/12345');
  });
});
