import { PaymentScope } from '../../../common/permissions/payment-scope';
import { roundMoney, sumMoney } from '../../../common/utils/money.util';
import { Payment } from '../entities/payment.entity';

/**
 * A scoped user's view of a payment: only the services of their departments, with the payment's money (total, paid,
 * remaining, refunded, movements) as those services' share. The share is taken of all the payment's services, not of
 * its total: a cancelled package contract is billed for less than its lines. Mutates and returns the payment; without
 * a scope, or when every service is in it, unchanged.
 */
export const scopePaymentView = (payment: Payment, scope: PaymentScope): Payment => {
  if (!scope) return payment;
  const all = payment.items ?? [];
  const visible = all.filter((i) => scope.includes(i.departmentId));
  if (visible.length === all.length) return payment;
  const allTotal = sumMoney(all.map((i) => i.amount));
  const share = allTotal > 0 ? sumMoney(visible.map((i) => i.amount)) / allTotal : 0;
  const part = (v: number) => roundMoney(v * share);
  payment.items = visible;
  payment.totalAmount = part(payment.totalAmount);
  payment.paidAmount = part(payment.paidAmount);
  payment.remainingAmount = part(payment.remainingAmount);
  payment.refundedAmount = part(payment.refundedAmount);
  if (payment.transactions) payment.transactions = payment.transactions.map((t) => Object.assign(t, { amount: part(t.amount) }));
  if (payment.queueTickets) payment.queueTickets = payment.queueTickets.filter((t) => scope.includes(t.departmentId));
  payment.scopedPartial = true;
  return payment;
};
