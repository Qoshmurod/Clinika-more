import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AuthUser } from '../types/auth.types';

/** Departments whose payments a user may see; `null` = every department. */
export type PaymentScope = string[] | null;

/**
 * Super admin and PAYMENTS_VIEW_ALL holders see every payment; anyone else only the services (and the matching share of
 * the money) of the departments of their role and of their own account.
 */
export const paymentScopeOf = (user: Pick<AuthUser, 'isSuperAdmin' | 'permissions' | 'paymentDepartments'>): PaymentScope =>
  user.isSuperAdmin || user.permissions.includes('PAYMENTS_VIEW_ALL') ? null : [...(user.paymentDepartments ?? [])];

/** SQL: share (0..1, of all its services) of a payment's money that belongs to the scope departments; `param` is a `$n` holding uuid[] or NULL. */
export const scopeShareSql = (pay: string, param: string): string =>
  `(CASE WHEN ${param}::uuid[] IS NULL THEN 1 ELSE COALESCE((SELECT SUM(ssi.amount) FILTER (WHERE ssi.department_id = ANY(${param}::uuid[])) / NULLIF(SUM(ssi.amount), 0) FROM payment_items ssi WHERE ssi.payment_id = ${pay}.id), 0) END)`;

/** SQL: the payment has a service of the scope departments (always true without a scope). */
export const scopeVisibleSql = (pay: string, param: string): string =>
  `(${param}::uuid[] IS NULL OR EXISTS (SELECT 1 FROM payment_items svi WHERE svi.payment_id = ${pay}.id AND svi.department_id = ANY(${param}::uuid[])))`;

export const assertDepartmentsExist = async (manager: EntityManager, ids: string[]): Promise<void> => {
  if (!ids.length) return;
  const [row]: { n: number }[] = await manager.query('SELECT COUNT(*)::int AS n FROM departments WHERE id = ANY($1::uuid[])', [ids]);
  if (Number(row?.n ?? 0) !== ids.length) throw new BadRequestException('Unknown department id(s)');
};
