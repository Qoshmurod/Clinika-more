import { BadRequestException, ForbiddenException } from '@nestjs/common';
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

/** Super admin accounts are invisible to everyone else: lists skip them, lookups answer 404 (not 403 — no existence leak). */
export const hiddenFrom = (viewer: Pick<AuthUser, 'isSuperAdmin'>, user: { role: Role }): boolean =>
  user.role === Role.SUPER_ADMIN && !viewer.isSuperAdmin;

/**
 * M6: a super admin account's last login time is a super admin's business (like its audit / login-history rows,
 * spec §3.7) — a non-super-admin viewer gets `lastLoginAt: null`. Returns a copy; the row is not mutated.
 */
export const withVisibleLastLogin = <T extends { role: Role; lastLoginAt: Date | null }>(user: T, viewer: Pick<AuthUser, 'isSuperAdmin'>): T =>
  user.role === Role.SUPER_ADMIN && !viewer.isSuperAdmin ? { ...user, lastLoginAt: null } : user;
