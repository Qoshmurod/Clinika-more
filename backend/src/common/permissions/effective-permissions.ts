import { Role } from '../constants/enums';
import { inCatalogOrder, PERMISSION_CODES, PermissionCode } from './permissions.catalog';

export interface EffectiveInput {
  role: Role;
  rolePermissions: string[];
  /** Role codes flagged `can_grant` (a subset of `rolePermissions`). */
  roleGrantable?: string[];
  grants: { permission: string; canGrant: boolean }[];
}

export interface EffectivePermissions {
  permissions: PermissionCode[];
  grantable: PermissionCode[];
}

/**
 * Spec §3.3: super admin → everything (and may grant everything); kiosk → nothing;
 * STAFF / DOCTOR → role permissions ∪ direct grants, grantable = role codes and grants with `canGrant`.
 */
export const resolveEffective = ({ role, rolePermissions, roleGrantable = [], grants }: EffectiveInput): EffectivePermissions => {
  if (role === Role.SUPER_ADMIN) return { permissions: [...PERMISSION_CODES], grantable: [...PERMISSION_CODES] };
  if (role === Role.KIOSK) return { permissions: [], grantable: [] };
  return {
    permissions: inCatalogOrder([...rolePermissions, ...grants.map((g) => g.permission)]),
    grantable: inCatalogOrder([...roleGrantable, ...grants.filter((g) => g.canGrant).map((g) => g.permission)]),
  };
};

/** Any-of check used by services for rules the guard cannot express (super admin → always true). */
export const hasAnyPermission = (
  user: { isSuperAdmin: boolean; permissions: readonly PermissionCode[] },
  codes: readonly PermissionCode[],
): boolean => user.isSuperAdmin || codes.some((code) => user.permissions.includes(code));
