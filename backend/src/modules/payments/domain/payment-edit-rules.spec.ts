import { PaymentStatus, QueueStatus } from '../../../common/constants/enums';
import { checkEditable, checkTicketsChangeable, EditablePaymentFacts } from './payment-edit-rules';

const facts = (over: Partial<EditablePaymentFacts> = {}): EditablePaymentFacts => ({
  status: PaymentStatus.PAID,
  refundedAmount: 0,
  patientContractId: null,
  deletedAt: null,
  createdDay: '2026-10-25',
  txDays: ['2026-10-25'],
  paymentTxCount: 1,
  ...over,
});
const money = { items: false, money: true };
const items = { items: true, money: false };

describe('checkEditable', () => {
  it('a same-day payment with one movement → ok', () => {
    expect(checkEditable(facts(), { items: true, money: true })).toEqual({ ok: true });
  });

  it('deleted payment → DELETED', () => {
    expect(checkEditable(facts({ deletedAt: new Date() }), items)).toEqual({ ok: false, reason: 'DELETED' });
  });

  it('cancelled payment → CANCELLED', () => {
    expect(checkEditable(facts({ status: PaymentStatus.CANCELLED, txDays: [], paymentTxCount: 0 }), items)).toEqual({
      ok: false,
      reason: 'CANCELLED',
    });
  });

  it('patient contract payment → CONTRACT_PAYMENT', () => {
    expect(checkEditable(facts({ patientContractId: 'c1' }), items)).toEqual({ ok: false, reason: 'CONTRACT_PAYMENT' });
  });

  it('refunded payment → REFUNDED', () => {
    expect(checkEditable(facts({ refundedAmount: 1000 }), items)).toEqual({ ok: false, reason: 'REFUNDED' });
  });

  it('top-up on a later day → LATER_MOVEMENTS', () => {
    expect(checkEditable(facts({ txDays: ['2026-10-25', '2026-10-26'], paymentTxCount: 2 }), items)).toEqual({
      ok: false,
      reason: 'LATER_MOVEMENTS',
    });
  });

  it('two PAYMENT movements + money change → MULTIPLE_MOVEMENTS', () => {
    expect(checkEditable(facts({ txDays: ['2026-10-25', '2026-10-25'], paymentTxCount: 2 }), money)).toEqual({
      ok: false,
      reason: 'MULTIPLE_MOVEMENTS',
    });
  });

  it('two movements + items-only change → ok', () => {
    expect(checkEditable(facts({ txDays: ['2026-10-25', '2026-10-25'], paymentTxCount: 2 }), items)).toEqual({ ok: true });
  });

  it('unpaid payment (no movements) may change money', () => {
    expect(checkEditable(facts({ status: PaymentStatus.UNPAID, txDays: [], paymentTxCount: 0 }), money)).toEqual({ ok: true });
  });
});

describe('checkTicketsChangeable', () => {
  it('tickets WAITING/CANCELLED without visit → changeable', () => {
    expect(
      checkTicketsChangeable([
        { status: QueueStatus.WAITING, hasVisit: false },
        { status: QueueStatus.CANCELLED, hasVisit: false },
      ]),
    ).toBe(true);
    expect(checkTicketsChangeable([])).toBe(true);
  });

  it('any CALLED or a visit → not changeable', () => {
    expect(checkTicketsChangeable([{ status: QueueStatus.WAITING, hasVisit: false }, { status: QueueStatus.CALLED, hasVisit: false }])).toBe(false);
    expect(checkTicketsChangeable([{ status: QueueStatus.CANCELLED, hasVisit: true }])).toBe(false);
    expect(checkTicketsChangeable([{ status: QueueStatus.SKIPPED, hasVisit: false }])).toBe(false);
    expect(checkTicketsChangeable([{ status: QueueStatus.COMPLETED, hasVisit: true }])).toBe(false);
  });
});
