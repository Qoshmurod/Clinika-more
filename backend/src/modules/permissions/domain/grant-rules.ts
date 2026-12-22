import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role } from '../../../common/constants/enums';
import { PermissionCode } from '../../../common/permissions/permissions.catalog';
import { PERMISSION_ACCOUNT_TYPES } from '../user-access';

export interface GrantRequest {
  permission: PermissionCode;
  enabled: boolean;
  canGrant?: boolean;
}

/**
 * Who may change a direct grant (spec §3.6). Targets are STAFF / DOCTOR accounts only. A super admin may change anything,
 * including `canGrant`. A delegate (the code is in their `grantable`) may give or take that code from someone else, but
 * never `canGrant=true`, never on themselves and never on a grant that carries `canGrant` — that stays a super admin's call.
 */
export const checkGrant = (
  actor: { id: string; isSuperAdmin: boolean; grantable: readonly PermissionCode[] },
  target: { id: string; role: Role },
  existing: { canGrant: boolean } | null,
  req: GrantRequest,
): void => {
  if (!PERMISSION_ACCOUNT_TYPES.includes(target.role)) {
    throw new BadRequestException('Permissions can be granted to STAFF and DOCTOR accounts only');
  }
  if (actor.isSuperAdmin) return;
  if (target.id === actor.id) throw new ForbiddenException('You cannot change your own permissions');
  if (!actor.grantable.includes(req.permission)) throw new ForbiddenException(`You cannot grant ${req.permission}`);
  if (req.canGrant) throw new ForbiddenException('Only a super admin can allow re-granting');
  if (existing?.canGrant) throw new ForbiddenException('Only a super admin can change a grant that allows re-granting');
};

/**
 * M4: a delegate (not super admin) sees in a user's permission row only the codes they may grant themselves — the role
 * part and the direct grants are both filtered to `actor.grantable`. Returns a copy; a super admin gets the row as is.
 */
export const visibleToGranter = <T extends { rolePermissions: PermissionCode[]; grants: { permission: PermissionCode; canGrant: boolean }[] }>(
  row: T,
  actor: { isSuperAdmin: boolean; grantable: readonly PermissionCode[] },
): T => {
  if (actor.isSuperAdmin) return row;
  const grantable = new Set(actor.grantable);
  return { ...row, rolePermissions: row.rolePermissions.filter((c) => grantable.has(c)), grants: row.grants.filter((g) => grantable.has(g.permission)) };
};

/** A role as the assignment rules see it: its codes and the codes its holders may pass on. */
export interface AssignableRole {
  permissions: readonly PermissionCode[];
  grantable: readonly PermissionCode[];
}

/**
 * A delegate may hand out a role only when it gives nothing the delegate could not grant one by one: every code is in
 * their `grantable`, and the role lets no one re-grant (that stays a super admin's call, as `canGrant` on a grant).
 */
export const canAssignRole = (actor: { isSuperAdmin: boolean; grantable: readonly PermissionCode[] }, role: AssignableRole): boolean =>
  actor.isSuperAdmin || (role.grantable.length === 0 && role.permissions.every((c) => actor.grantable.includes(c)));

/**
 * Who may set a user's role (`roleId`, null = no role). Targets are STAFF / DOCTOR accounts only. A super admin may set
 * any role. A delegate may not change their own role, and both the current role (taken away) and the new one (given)
 * must pass `canAssignRole` — so a delegate never removes or adds a code outside their own `grantable`.
 */
export const checkRoleAssignment = (
  actor: { id: string; isSuperAdmin: boolean; grantable: readonly PermissionCode[] },
  target: { id: string; role: Role },
  current: AssignableRole | null,
  next: AssignableRole | null,
): void => {
  if (!PERMISSION_ACCOUNT_TYPES.includes(target.role)) {
    throw new BadRequestException('A role can be assigned to STAFF and DOCTOR accounts only');
  }
  if (actor.isSuperAdmin) return;
  if (target.id === actor.id) throw new ForbiddenException('You cannot change your own role');
  if (current && !canAssignRole(actor, current)) throw new ForbiddenException('You cannot take this user\'s current role away');
  if (next && !canAssignRole(actor, next)) throw new ForbiddenException('You cannot assign this role');
};
