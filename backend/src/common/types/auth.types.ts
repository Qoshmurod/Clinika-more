import { Role } from '../constants/enums';
import { PermissionCode } from '../permissions/permissions.catalog';

/** Payload signed into the access token. */
export interface JwtAccessPayload {
  sub: string;
  role: Role;
  login: string;
  /** Milliseconds; `iat` has whole seconds only. Missing in tokens of older versions. */
  issuedAt?: number;
  iat?: number;
}

export interface JwtRefreshPayload {
  sub: string;
  jti: string;
}

/** What `@CurrentUser()` returns — loaded from DB on every request by JwtStrategy. */
export interface AuthUser {
  id: string;
  login: string;
  role: Role;
  firstName: string;
  lastName: string;
  mustChangePassword: boolean;
  /** Must connect an authenticator app before anything else opens. */
  mustSetupTwoFactor?: boolean;
  doctorId: string | null;
  /** null — head office: may work in any branch. Everybody else is locked to this one. */
  branchId: string | null;
  /** role === SUPER_ADMIN */
  isSuperAdmin: boolean;
  /** Effective permissions (spec §3.3): super admin → all; KIOSK → none; otherwise role ∪ direct grants. */
  permissions: PermissionCode[];
  /** Codes this user may grant to others: super admin → all; otherwise role codes and direct grants with `can_grant`. */
  grantable: PermissionCode[];
  roleId: string | null;
  roleName: string | null;
  /** Departments of the role and of the account itself (payments scope when PAYMENTS_VIEW_ALL is missing). */
  paymentDepartments?: string[];
}

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}
