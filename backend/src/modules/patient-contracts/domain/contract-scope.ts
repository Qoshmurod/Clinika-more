import { PaymentScope } from '../../../common/permissions/payment-scope';
import { roundMoney, sumMoney } from '../../../common/utils/money.util';
import { PatientContract } from '../entities/patient-contract.entity';

/** SQL: department of a contract line `i` — the one it was billed under, else (a draft) the service's current one. */
export const CONTRACT_ITEM_DEPARTMENT_SQL = `COALESCE(
  (SELECT spi.department_id FROM payment_items spi WHERE spi.id = i.payment_item_id),
  (SELECT ss.department_id FROM services ss WHERE ss.id = i.service_id))`;

export type ScopeAccess = 'all' | 'some' | 'none';

/** How much of a contract, given the departments of its lines, a scoped user may see. */
export const scopeAccess = (lineDepartments: string[], scope: PaymentScope): ScopeAccess => {
  if (!scope) return 'all';
  const inside = lineDepartments.filter((d) => scope.includes(d)).length;
  if (inside === 0) return 'none';
  return inside === lineDepartments.length ? 'all' : 'some';
};

/**
 * A scoped user's view of a contract: only the lines of their departments and those lines' share of the money.
 * `departments` maps line id → department id. Mutates and returns the contract.
 */
export const scopeContract = (contract: PatientContract, departments: Map<string, string>, scope: PaymentScope): PatientContract => {
  if (!scope) return contract;
  const all = contract.items ?? [];
  const visible = all.filter((i) => scope.includes(departments.get(i.id) ?? ''));
  if (visible.length === all.length) return contract;
  const totalOf = (items: typeof all) => sumMoney(items.map((i) => roundMoney(i.priceAtMoment * i.quantity)));
  const allTotal = totalOf(all);
  const share = allTotal > 0 ? totalOf(visible) / allTotal : 0;
  contract.items = visible;
  contract.totalAmount = roundMoney(contract.totalAmount * share);
  contract.paidAmount = roundMoney(contract.paidAmount * share);
  return contract;
};
