import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../constants/enums';
import { Permissions } from '../decorators/permissions.decorator';
import { Public } from '../decorators/public.decorator';
import { Roles } from '../decorators/roles.decorator';
import { PermissionCode } from '../permissions/permissions.catalog';
import { AuthUser } from '../types/auth.types';
import { AccessGuard } from './access.guard';

/* Real decorators on a dummy controller; the guard reads them through a real Reflector. */
class OpenController {
  plain(): void {}
  @Public() open(): void {}
  @Roles(Role.DOCTOR) doctorOnly(): void {}
  @Permissions('SYSTEM_UPDATE') audit(): void {}
  @Permissions('REPORTS_DAILY', 'REPORTS_MONTHLY') anyReport(): void {}
  @Roles(Role.DOCTOR) @Permissions('APPOINTMENTS_MANAGE') call(): void {}
}

@Permissions('PAYMENTS_VIEW')
class PaymentsController {
  list(): void {}
  @Permissions('PAYMENTS_EDIT') refund(): void {}
  @Roles(Role.SUPER_ADMIN) wipe(): void {}
}

/* Mirrors UsersController: class-level STAFF_VIEW, reset-password super admin only. */
@Permissions('STAFF_VIEW')
class StaffController {
  list(): void {}
  @Roles(Role.SUPER_ADMIN) resetPassword(): void {}
}

const user = (role: Role, permissions: PermissionCode[] = []): AuthUser => ({
  id: 'u1',
  login: 'u1',
  role,
  firstName: 'A',
  lastName: 'B',
  mustChangePassword: false, branchId: null,
  doctorId: role === Role.DOCTOR ? 'd1' : null,
  isSuperAdmin: role === Role.SUPER_ADMIN,
  permissions,
  grantable: [],
  roleId: null,
  roleName: null,
});

const ctx = (controller: new () => object, handler: string, authUser?: AuthUser): ExecutionContext =>
  ({
    getHandler: () => (controller.prototype as Record<string, unknown>)[handler],
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ user: authUser }) }),
  }) as unknown as ExecutionContext;

describe('AccessGuard', () => {
  const guard = new AccessGuard(new Reflector());
  const allowed = (c: ExecutionContext): boolean => {
    try {
      return guard.canActivate(c);
    } catch (error) {
      if (error instanceof ForbiddenException) return false;
      throw error;
    }
  };

  it('no metadata → allow', () => {
    expect(allowed(ctx(OpenController, 'plain', user(Role.KIOSK)))).toBe(true);
  });

  it('@Public → allow', () => {
    expect(allowed(ctx(OpenController, 'open'))).toBe(true);
  });

  it('@Roles(DOCTOR) allows doctor, denies super admin', () => {
    expect(allowed(ctx(OpenController, 'doctorOnly', user(Role.DOCTOR)))).toBe(true);
    expect(allowed(ctx(OpenController, 'doctorOnly', user(Role.SUPER_ADMIN)))).toBe(false);
  });

  it('@Permissions(X) allows super admin', () => {
    expect(allowed(ctx(OpenController, 'audit', user(Role.SUPER_ADMIN)))).toBe(true);
    expect(allowed(ctx(OpenController, 'audit', user(Role.STAFF, ['SYSTEM_UPDATE'])))).toBe(true);
    expect(allowed(ctx(OpenController, 'audit', user(Role.STAFF, ['STAFF_VIEW'])))).toBe(false);
  });

  it('@Permissions(X,Y) any-of', () => {
    expect(allowed(ctx(OpenController, 'anyReport', user(Role.STAFF, ['REPORTS_MONTHLY'])))).toBe(true);
    expect(allowed(ctx(OpenController, 'anyReport', user(Role.DOCTOR, ['REPORTS_DAILY'])))).toBe(true);
    expect(allowed(ctx(OpenController, 'anyReport', user(Role.STAFF, ['REPORTS_EXPORT'])))).toBe(false);
  });

  it('@Roles(DOCTOR)+@Permissions(APPOINTMENTS_MANAGE) → doctor OR permission holder', () => {
    expect(allowed(ctx(OpenController, 'call', user(Role.DOCTOR)))).toBe(true);
    expect(allowed(ctx(OpenController, 'call', user(Role.STAFF, ['APPOINTMENTS_MANAGE'])))).toBe(true);
    expect(allowed(ctx(OpenController, 'call', user(Role.SUPER_ADMIN)))).toBe(true);
    expect(allowed(ctx(OpenController, 'call', user(Role.STAFF, ['APPOINTMENTS_VIEW'])))).toBe(false);
    expect(allowed(ctx(OpenController, 'call', user(Role.KIOSK)))).toBe(false);
  });

  it('method-level access metadata replaces the class-level one', () => {
    expect(allowed(ctx(PaymentsController, 'list', user(Role.STAFF, ['PAYMENTS_VIEW'])))).toBe(true);
    expect(allowed(ctx(PaymentsController, 'refund', user(Role.STAFF, ['PAYMENTS_VIEW'])))).toBe(false);
    expect(allowed(ctx(PaymentsController, 'refund', user(Role.STAFF, ['PAYMENTS_EDIT'])))).toBe(true);
    // a class-level permission must not open a super-admin-only handler
    expect(allowed(ctx(PaymentsController, 'wipe', user(Role.STAFF, ['PAYMENTS_VIEW'])))).toBe(false);
    expect(allowed(ctx(PaymentsController, 'wipe', user(Role.SUPER_ADMIN)))).toBe(true);
  });

  it('handler @Roles(SUPER_ADMIN) replaces class @Permissions(STAFF_VIEW): STAFF_VIEW holder denied, super admin allowed', () => {
    const manager = user(Role.STAFF, ['STAFF_VIEW', 'STAFF_MANAGE']);
    expect(allowed(ctx(StaffController, 'list', manager))).toBe(true);
    expect(allowed(ctx(StaffController, 'resetPassword', manager))).toBe(false);
    expect(allowed(ctx(StaffController, 'resetPassword', user(Role.SUPER_ADMIN)))).toBe(true);
  });

  it('denied → ForbiddenException', () => {
    expect(() => guard.canActivate(ctx(OpenController, 'audit', user(Role.STAFF)))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(ctx(OpenController, 'audit'))).toThrow(ForbiddenException);
  });
});
