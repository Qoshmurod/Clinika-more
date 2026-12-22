import { Payment } from '../entities/payment.entity';
import { scopePaymentView } from './payment-scope-view';

const payment = (over: Partial<Payment> = {}): Payment =>
  ({
    totalAmount: 300,
    paidAmount: 150,
    remainingAmount: 150,
    refundedAmount: 0,
    items: [
      { departmentId: 'a', amount: 100 },
      { departmentId: 'b', amount: 200 },
    ],
    transactions: [{ amount: 150 }],
    queueTickets: [{ departmentId: 'a' }, { departmentId: 'b' }],
    ...over,
  }) as unknown as Payment;

describe('scopePaymentView', () => {
  it('leaves the payment alone without a scope or when every service is in it', () => {
    expect(scopePaymentView(payment(), null)).toEqual(payment());
    expect(scopePaymentView(payment(), ['a', 'b'])).toEqual(payment());
  });

  it('keeps only the services, money share and tickets of the scope', () => {
    const p = scopePaymentView(payment(), ['a']);
    expect(p.items).toEqual([{ departmentId: 'a', amount: 100 }]);
    expect(p).toMatchObject({ totalAmount: 100, paidAmount: 50, remainingAmount: 50, scopedPartial: true });
    expect(p.transactions).toEqual([{ amount: 50 }]);
    expect(p.queueTickets).toEqual([{ departmentId: 'a' }]);
  });

  it('a cancelled contract billed only for its used services never shows more money than there is', () => {
    const p = scopePaymentView(payment({ totalAmount: 60, paidAmount: 300, remainingAmount: 0, refundedAmount: 240 }), ['b']);
    expect(p).toMatchObject({ totalAmount: 40, paidAmount: 200, refundedAmount: 160 });
  });

  it('shows no money when the services cost nothing', () => {
    const free = payment({ totalAmount: 0, paidAmount: 0, remainingAmount: 0, items: [{ departmentId: 'a', amount: 0 }, { departmentId: 'b', amount: 0 }] as Payment['items'] });
    expect(scopePaymentView(free, ['a'])).toMatchObject({ totalAmount: 0, paidAmount: 0 });
  });
});
