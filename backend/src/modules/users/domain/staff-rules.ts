import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { ERROR_CODES } from '../../../common/constants/app.constants';
import { Role } from '../../../common/constants/enums';
import { hasAnyPermission } from '../../../common/permissions/effective-permissions';
import { AuthUser } from '../../../common/types/auth.types';
import { PERMISSION_ACCOUNT_TYPES } from '../../permissions/user-access';

export interface StaffChange {
  role?: Role;
  roleId?: string | null;
  /** The request carries doctor-profile fields (`doctor`: specialty, room, schedule, services) — PATCH only. */
  doctorProfile?: boolean;
}

export interface StaffTarget {
  role: Role;
  roleId?: string | null;
  /** Has direct `user_permissions` rows. */
  hasGrants?: boolean;
}

/**
 * Staff management rules (spec §3.6) on top of `STAFF_MANAGE`: super admin accounts — and making someone super admin —
 * are a super admin's business; only a super admin assigns a permission role; a role fits STAFF / DOCTOR accounts only.
 * A non-super-admin changes the account type only of a user without role and direct grants, since a switch to
 * KIOSK / SUPER_ADMIN drops both (controller ruling). Doctor-profile fields on PATCH also need `DOCTORS_MANAGE` (M2).
 * `target` is null when creating; re-sending a current value is no change.
 */
export const assertCanManageUser = (actor: AuthUser, target: StaffTarget | null, change: StaffChange): void => {
  const roleIdChanges = change.roleId !== undefined && change.roleId !== (target?.roleId ?? null);
  const typeChanges = target !== null && change.role !== undefined && change.role !== target.role;
  if (!actor.isSuperAdmin) {
    if (target?.role === Role.SUPER_ADMIN || change.role === Role.SUPER_ADMIN) {
      throw new ForbiddenException('Only a super admin can manage super admin accounts');
    }
    if (roleIdChanges) throw new ForbiddenException('Only a super admin can assign a role');
    if (typeChanges && (target.roleId || target.hasGrants)) {
      throw new ForbiddenException('Only a super admin can change the account type of a user with a role or direct permissions');
    }
  }
  // M2: the doctor profile is DOCTORS_MANAGE's (as PATCH /doctors/:id), STAFF_MANAGE alone does not open it
  if (change.doctorProfile && !hasAnyPermission(actor, ['DOCTORS_MANAGE'])) {
    throw new ForbiddenException('Changing the doctor profile needs DOCTORS_MANAGE');
  }
  const resultingRole = change.role ?? target?.role;
  if (change.roleId && resultingRole && !PERMISSION_ACCOUNT_TYPES.includes(resultingRole)) {
    throw new BadRequestException('A role can be assigned to STAFF and DOCTOR accounts only');
  }
};

/**
 * Super admin accounts are invisible to everyone else, and head office accounts to branch employees: lists skip them,
 * lookups answer 404 (not 403 — no existence leak).
 */
export const hiddenFrom = (viewer: Pick<AuthUser, 'isSuperAdmin' | 'branchId'>, user: { role: Role; branchId: string | null }): boolean =>
  (user.role === Role.SUPER_ADMIN && !viewer.isSuperAdmin) || (!!viewer.branchId && !user.branchId);

export interface StaffBranchChange {
  /** Account type after the change. */
  role: Role;
  /** Branch sent by the client: undefined — not sent, null — head office. */
  requested: string | null | undefined;
  /** Current branch; undefined when creating. */
  current: string | null | undefined;
  /** Used for a new account when the client sent none: the branch the head office works in now. */
  fallback: string | null;
  hasDoctorProfile?: boolean;
}

/**
 * The branch an account ends up in (null — head office). A branch employee can only staff their own branch. Head office
 * accounts see every branch, so only a super admin opens one, and only for STAFF. A doctor's queue, visits and contracts
 * stay in the branch, so an account with a doctor profile never moves: the new branch opens a new account.
 */
export const resolveStaffBranch = (actor: Pick<AuthUser, 'isSuperAdmin' | 'branchId'>, c: StaffBranchChange): string | null => {
  if (c.role === Role.SUPER_ADMIN) return null;
  let branchId: string | null;
  if (actor.branchId) {
    if (c.requested !== undefined && c.requested !== actor.branchId) {
      throw new ForbiddenException({ code: ERROR_CODES.BRANCH_FORBIDDEN, message: 'You can manage employees of your own branch only' });
    }
    branchId = actor.branchId;
  } else if (c.requested !== undefined) branchId = c.requested;
  else branchId = c.current ?? (c.current === undefined || c.role !== Role.STAFF ? c.fallback : null);

  if (!branchId && c.role !== Role.STAFF) throw new BadRequestException({ code: ERROR_CODES.BRANCH_REQUIRED, message: 'Choose the branch of the employee' });
  if (!branchId && c.current !== null) {
    // Never silently: a missing branch must not turn into access to all of them
    if (c.requested === undefined) throw new BadRequestException({ code: ERROR_CODES.BRANCH_REQUIRED, message: 'Choose the branch of the employee' });
    if (!actor.isSuperAdmin) throw new ForbiddenException('Only a super admin can open a head office account');
  }
  if (c.hasDoctorProfile && c.current !== undefined && branchId !== c.current) {
    throw new ConflictException({ code: 'DOCTOR_BRANCH_FIXED', message: 'A doctor cannot move to another branch: create a new account there' });
  }
  return branchId;
};

/**
 * M6: a super admin account's last login time is a super admin's business (like its audit / login-history rows,
 * spec §3.7) — a non-super-admin viewer gets `lastLoginAt: null`. Returns a copy; the row is not mutated.
 */
export const withVisibleLastLogin = <T extends { role: Role; lastLoginAt: Date | null }>(user: T, viewer: Pick<AuthUser, 'isSuperAdmin'>): T =>
  user.role === Role.SUPER_ADMIN && !viewer.isSuperAdmin ? { ...user, lastLoginAt: null } : user;
