import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role } from '../../../common/constants/enums';
import { PermissionCode } from '../../../common/permissions/permissions.catalog';
import { AuthUser } from '../../../common/types/auth.types';
import { assertCanManageUser, withVisibleLastLogin } from './staff-rules';

const actor = (role: Role, permissions: PermissionCode[] = []): AuthUser => ({
  id: 'actor',
  login: 'actor',
  role,
  firstName: 'A',
  lastName: 'B',
  mustChangePassword: false,
  doctorId: null,
  isSuperAdmin: role === Role.SUPER_ADMIN,
  permissions,
  grantable: [],
  roleId: null,
  roleName: null,
});

const superAdmin = actor(Role.SUPER_ADMIN);
const manager = actor(Role.STAFF, ['STAFF_VIEW', 'STAFF_MANAGE']);

describe('assertCanManageUser', () => {
  it('staff manager cannot create SUPER_ADMIN', () => {
    expect(() => assertCanManageUser(manager, null, { role: Role.SUPER_ADMIN })).toThrow(ForbiddenException);
    expect(() => assertCanManageUser(manager, null, { role: Role.STAFF })).not.toThrow();
    expect(() => assertCanManageUser(manager, null, { role: Role.KIOSK })).not.toThrow();
  });

  it('staff manager cannot edit a super admin', () => {
    expect(() => assertCanManageUser(manager, { role: Role.SUPER_ADMIN }, {})).toThrow(ForbiddenException);
    expect(() => assertCanManageUser(manager, { role: Role.SUPER_ADMIN }, { role: Role.STAFF })).toThrow(ForbiddenException);
    // promoting someone to super admin is a super admin's job too
    expect(() => assertCanManageUser(manager, { role: Role.STAFF }, { role: Role.SUPER_ADMIN })).toThrow(ForbiddenException);
    expect(() => assertCanManageUser(manager, { role: Role.DOCTOR }, {})).not.toThrow();
  });

  it('only super admin sets roleId', () => {
    expect(() => assertCanManageUser(manager, null, { role: Role.STAFF, roleId: 'r1' })).toThrow(ForbiddenException);
    expect(() => assertCanManageUser(manager, { role: Role.STAFF, roleId: 'r1' }, { roleId: 'r2' })).toThrow(ForbiddenException);
    expect(() => assertCanManageUser(manager, { role: Role.STAFF, roleId: 'r1' }, { roleId: null })).toThrow(ForbiddenException);
    expect(() => assertCanManageUser(superAdmin, { role: Role.STAFF, roleId: 'r1' }, { roleId: 'r2' })).not.toThrow();
  });

  it('a staff manager re-sending the unchanged roleId is not a change', () => {
    expect(() => assertCanManageUser(manager, { role: Role.STAFF, roleId: 'r1' }, { roleId: 'r1' })).not.toThrow();
    expect(() => assertCanManageUser(manager, { role: Role.STAFF, roleId: null }, { roleId: null })).not.toThrow();
    expect(() => assertCanManageUser(manager, null, { role: Role.STAFF, roleId: null })).not.toThrow();
  });

  it('staff manager changes the account type only of a user without role and grants', () => {
    expect(() => assertCanManageUser(manager, { role: Role.STAFF, roleId: 'r1' }, { role: Role.DOCTOR })).toThrow(ForbiddenException);
    expect(() => assertCanManageUser(manager, { role: Role.STAFF, roleId: null, hasGrants: true }, { role: Role.KIOSK })).toThrow(
      ForbiddenException,
    );
    expect(() => assertCanManageUser(manager, { role: Role.DOCTOR, roleId: null, hasGrants: false }, { role: Role.STAFF })).not.toThrow();
    expect(() => assertCanManageUser(manager, { role: Role.KIOSK, roleId: null }, { role: Role.STAFF })).not.toThrow();
    // re-sending the current type is not a change
    expect(() => assertCanManageUser(manager, { role: Role.STAFF, roleId: 'r1', hasGrants: true }, { role: Role.STAFF })).not.toThrow();
    // other edits of a user with a role / grants stay allowed
    expect(() => assertCanManageUser(manager, { role: Role.STAFF, roleId: 'r1', hasGrants: true }, {})).not.toThrow();
  });

  it('super admin changes the account type regardless of role and grants', () => {
    expect(() => assertCanManageUser(superAdmin, { role: Role.STAFF, roleId: 'r1', hasGrants: true }, { role: Role.KIOSK })).not.toThrow();
    expect(() => assertCanManageUser(superAdmin, { role: Role.DOCTOR, roleId: 'r1', hasGrants: true }, { role: Role.STAFF })).not.toThrow();
  });

  it('super admin may do all', () => {
    expect(() => assertCanManageUser(superAdmin, null, { role: Role.SUPER_ADMIN })).not.toThrow();
    expect(() => assertCanManageUser(superAdmin, { role: Role.SUPER_ADMIN }, { role: Role.STAFF, roleId: 'r1' })).not.toThrow();
    expect(() => assertCanManageUser(superAdmin, null, { role: Role.DOCTOR, roleId: 'r1' })).not.toThrow();
  });

  it('roleId on KIOSK target → BadRequest', () => {
    expect(() => assertCanManageUser(superAdmin, { role: Role.KIOSK }, { roleId: 'r1' })).toThrow(BadRequestException);
    expect(() => assertCanManageUser(superAdmin, null, { role: Role.KIOSK, roleId: 'r1' })).toThrow(BadRequestException);
    expect(() => assertCanManageUser(superAdmin, null, { role: Role.SUPER_ADMIN, roleId: 'r1' })).toThrow(BadRequestException);
    expect(() => assertCanManageUser(superAdmin, { role: Role.STAFF, roleId: 'r1' }, { role: Role.KIOSK, roleId: 'r1' })).toThrow(
      BadRequestException,
    );
    // clearing is always fine
    expect(() => assertCanManageUser(superAdmin, { role: Role.KIOSK }, { roleId: null })).not.toThrow();
  });

  it('doctor-profile fields on PATCH need DOCTORS_MANAGE too (M2)', () => {
    const doctorsManager = actor(Role.STAFF, ['STAFF_VIEW', 'STAFF_MANAGE', 'DOCTORS_MANAGE']);
    expect(() => assertCanManageUser(manager, { role: Role.DOCTOR }, { doctorProfile: true })).toThrow(ForbiddenException);
    expect(() => assertCanManageUser(manager, { role: Role.STAFF }, { role: Role.DOCTOR, doctorProfile: true })).toThrow(ForbiddenException);
    expect(() => assertCanManageUser(doctorsManager, { role: Role.DOCTOR }, { doctorProfile: true })).not.toThrow();
    expect(() => assertCanManageUser(superAdmin, { role: Role.DOCTOR }, { doctorProfile: true })).not.toThrow();
    // other fields of a doctor account stay a STAFF_MANAGE matter
    expect(() => assertCanManageUser(manager, { role: Role.DOCTOR }, {})).not.toThrow();
    expect(() => assertCanManageUser(manager, { role: Role.DOCTOR }, { doctorProfile: false })).not.toThrow();
  });
});

describe('withVisibleLastLogin (M6)', () => {
  const at = new Date('2026-10-25T08:00:00Z');
  const admin = { role: Role.SUPER_ADMIN, lastLoginAt: at };
  const staff = { role: Role.STAFF, lastLoginAt: at };

  it('hides a super admin account\'s last login from a non-super-admin viewer', () => {
    expect(withVisibleLastLogin(admin, manager)).toEqual({ role: Role.SUPER_ADMIN, lastLoginAt: null });
    expect(withVisibleLastLogin(admin, superAdmin)).toBe(admin);
  });

  it('keeps everyone else\'s last login', () => {
    expect(withVisibleLastLogin(staff, manager)).toBe(staff);
    expect(withVisibleLastLogin({ role: Role.DOCTOR, lastLoginAt: null }, manager)).toEqual({ role: Role.DOCTOR, lastLoginAt: null });
  });

  it('does not mutate the row', () => {
    withVisibleLastLogin(admin, manager);
    expect(admin.lastLoginAt).toBe(at);
  });
});
