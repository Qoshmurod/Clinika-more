import { hasAnyPermission } from '../../../common/permissions/effective-permissions';
import { AuthUser } from '../../../common/types/auth.types';

/** Whose notes a user may read: every department, some departments, and always their own visits. */
export interface RecordScope {
  all: boolean;
  departments: string[];
  doctorId: string | null;
}

type Viewer = Pick<AuthUser, 'isSuperAdmin' | 'permissions' | 'doctorId' | 'paymentDepartments'>;

/**
 * `null` = no access to medical records at all. MEDICAL_RECORDS_VIEW opens the departments of the role and the account;
 * a doctor always has the departments of their own services (`doctorDepartments`).
 */
export const recordScopeOf = (user: Viewer, doctorDepartments: string[]): RecordScope | null => {
  const all = hasAnyPermission(user, ['MEDICAL_RECORDS_VIEW_ALL']);
  const byCode = hasAnyPermission(user, ['MEDICAL_RECORDS_VIEW']);
  if (!all && !byCode && !user.doctorId) return null;
  return { all, doctorId: user.doctorId, departments: [...new Set([...(byCode ? (user.paymentDepartments ?? []) : []), ...doctorDepartments])] };
};

export const canReadVisit = (scope: RecordScope, visit: { doctorId: string; departmentId: string }): boolean =>
  scope.all || visit.doctorId === scope.doctorId || scope.departments.includes(visit.departmentId);
