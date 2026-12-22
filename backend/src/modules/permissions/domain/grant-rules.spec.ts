import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role } from '../../../common/constants/enums';
import { PERMISSION_CODES, PermissionCode } from '../../../common/permissions/permissions.catalog';
import { canAssignRole, checkGrant, checkRoleAssignment, visibleToGranter } from './grant-rules';

const superAdmin = { id: 'sa', isSuperAdmin: true, grantable: [...PERMISSION_CODES] };
const delegate = { id: 'mgr', isSuperAdmin: false, grantable: ['PAYMENTS_EDIT'] as PermissionCode[] };
const staff = { id: 'u1', role: Role.STAFF };
const doctor = { id: 'd1', role: Role.DOCTOR };

const grant = (permission: PermissionCode, enabled = true, canGrant?: boolean) => ({ permission, enabled, canGrant });

describe('checkGrant', () => {
  it('target SUPER_ADMIN or KIOSK → BadRequest', () => {
    expect(() => checkGrant(superAdmin, { id: 'x', role: Role.SUPER_ADMIN }, null, grant('SYSTEM_UPDATE'))).toThrow(BadRequestException);
    expect(() => checkGrant(superAdmin, { id: 'x', role: Role.KIOSK }, null, grant('SYSTEM_UPDATE'))).toThrow(BadRequestException);
    expect(() => checkGrant(delegate, { id: 'x', role: Role.KIOSK }, null, grant('PAYMENTS_EDIT'))).toThrow(BadRequestException);
    expect(() => checkGrant(superAdmin, staff, null, grant('SYSTEM_UPDATE'))).not.toThrow();
    expect(() => checkGrant(superAdmin, doctor, null, grant('SYSTEM_UPDATE'))).not.toThrow();
  });

  it('super admin may set canGrant', () => {
    expect(() => checkGrant(superAdmin, staff, null, grant('PAYMENTS_EDIT', true, true))).not.toThrow();
    expect(() => checkGrant(superAdmin, staff, { canGrant: true }, grant('PAYMENTS_EDIT', true, false))).not.toThrow();
    expect(() => checkGrant(superAdmin, staff, { canGrant: true }, grant('PAYMENTS_EDIT', false))).not.toThrow();
  });

  it('delegate grants only grantable codes', () => {
    expect(() => checkGrant(delegate, staff, null, grant('PAYMENTS_EDIT'))).not.toThrow();
    expect(() => checkGrant(delegate, staff, { canGrant: false }, grant('PAYMENTS_EDIT', false))).not.toThrow();
    expect(() => checkGrant(delegate, staff, null, grant('SYSTEM_UPDATE'))).toThrow(ForbiddenException);
    expect(() => checkGrant(delegate, staff, { canGrant: false }, grant('SYSTEM_UPDATE', false))).toThrow(ForbiddenException);
  });

  it('delegate cannot send canGrant=true', () => {
    expect(() => checkGrant(delegate, staff, null, grant('PAYMENTS_EDIT', true, true))).toThrow(ForbiddenException);
    expect(() => checkGrant(delegate, staff, null, grant('PAYMENTS_EDIT', true, false))).not.toThrow();
  });

  it('delegate cannot change own grants', () => {
    expect(() => checkGrant(delegate, { id: 'mgr', role: Role.STAFF }, null, grant('PAYMENTS_EDIT'))).toThrow(ForbiddenException);
    expect(() => checkGrant(delegate, { id: 'mgr', role: Role.STAFF }, { canGrant: true }, grant('PAYMENTS_EDIT', false))).toThrow(
      ForbiddenException,
    );
  });

  it('delegate cannot touch a grant that has canGrant=true', () => {
    expect(() => checkGrant(delegate, staff, { canGrant: true }, grant('PAYMENTS_EDIT', false))).toThrow(ForbiddenException);
    expect(() => checkGrant(delegate, staff, { canGrant: true }, grant('PAYMENTS_EDIT', true))).toThrow(ForbiddenException);
  });
});

describe('visibleToGranter (M4)', () => {
  const row = {
    id: 'u1',
    login: 'kassir',
    rolePermissions: ['PAYMENTS_VIEW', 'PAYMENTS_EDIT', 'SYSTEM_UPDATE'] as PermissionCode[],
    grants: [
      { permission: 'PAYMENTS_EDIT' as PermissionCode, canGrant: false },
      { permission: 'STAFF_VIEW' as PermissionCode, canGrant: true },
    ],
  };

  it('a delegate sees only the codes they may grant (role part and direct grants)', () => {
    expect(visibleToGranter(row, delegate)).toEqual({
      id: 'u1',
      login: 'kassir',
      rolePermissions: ['PAYMENTS_EDIT'],
      grants: [{ permission: 'PAYMENTS_EDIT', canGrant: false }],
    });
  });

  it('a super admin sees the whole row', () => {
    expect(visibleToGranter(row, superAdmin)).toBe(row);
  });

  it('does not mutate the row', () => {
    visibleToGranter(row, delegate);
    expect(row.rolePermissions).toHaveLength(3);
    expect(row.grants).toHaveLength(2);
  });
});

describe('role assignment', () => {
  const cashier = { permissions: ['PAYMENTS_EDIT'] as PermissionCode[], grantable: [] as PermissionCode[] };
  const wider = { permissions: ['PAYMENTS_EDIT', 'SYSTEM_UPDATE'] as PermissionCode[], grantable: [] as PermissionCode[] };
  const regranting = { permissions: ['PAYMENTS_EDIT'] as PermissionCode[], grantable: ['PAYMENTS_EDIT'] as PermissionCode[] };

  it('canAssignRole: delegate only within grantable and never a re-granting role', () => {
    expect(canAssignRole(delegate, cashier)).toBe(true);
    expect(canAssignRole(delegate, { permissions: [], grantable: [] })).toBe(true);
    expect(canAssignRole(delegate, wider)).toBe(false);
    expect(canAssignRole(delegate, regranting)).toBe(false);
    expect(canAssignRole(superAdmin, regranting)).toBe(true);
  });

  it('target SUPER_ADMIN or KIOSK → BadRequest', () => {
    expect(() => checkRoleAssignment(superAdmin, { id: 'x', role: Role.SUPER_ADMIN }, null, cashier)).toThrow(BadRequestException);
    expect(() => checkRoleAssignment(delegate, { id: 'x', role: Role.KIOSK }, null, cashier)).toThrow(BadRequestException);
  });

  it('super admin assigns and removes any role', () => {
    expect(() => checkRoleAssignment(superAdmin, staff, wider, regranting)).not.toThrow();
    expect(() => checkRoleAssignment(superAdmin, doctor, regranting, null)).not.toThrow();
  });

  it('delegate assigns, switches and removes roles inside their grantable', () => {
    expect(() => checkRoleAssignment(delegate, staff, null, cashier)).not.toThrow();
    expect(() => checkRoleAssignment(delegate, staff, cashier, null)).not.toThrow();
    expect(() => checkRoleAssignment(delegate, doctor, cashier, { permissions: [], grantable: [] })).not.toThrow();
  });

  it('delegate cannot give or take away codes outside their grantable, nor re-granting', () => {
    expect(() => checkRoleAssignment(delegate, staff, null, wider)).toThrow(ForbiddenException);
    expect(() => checkRoleAssignment(delegate, staff, wider, cashier)).toThrow(ForbiddenException);
    expect(() => checkRoleAssignment(delegate, staff, wider, null)).toThrow(ForbiddenException);
    expect(() => checkRoleAssignment(delegate, staff, null, regranting)).toThrow(ForbiddenException);
  });

  it('delegate cannot change their own role', () => {
    expect(() => checkRoleAssignment(delegate, { id: delegate.id, role: Role.STAFF }, null, cashier)).toThrow(ForbiddenException);
  });
});
