import { Role } from '../constants/enums';
import { hasAnyPermission, resolveEffective } from './effective-permissions';
import { PERMISSION_CODES } from './permissions.catalog';

describe('resolveEffective', () => {
  it('super admin gets all codes and all grantable', () => {
    const result = resolveEffective({ role: Role.SUPER_ADMIN, rolePermissions: [], grants: [] });
    expect(result.permissions).toEqual([...PERMISSION_CODES]);
    expect(result.grantable).toEqual([...PERMISSION_CODES]);
  });

  it('kiosk gets nothing even with grants', () => {
    const result = resolveEffective({
      role: Role.KIOSK,
      rolePermissions: ['PAYMENTS_VIEW'],
      grants: [{ permission: 'PAYMENTS_CREATE', canGrant: true }],
    });
    expect(result).toEqual({ permissions: [], grantable: [] });
  });

  it('staff = role ∪ grants, catalog order, unknown codes dropped', () => {
    const result = resolveEffective({
      role: Role.STAFF,
      rolePermissions: ['STAFF_VIEW', 'PAYMENTS_VIEW', 'ROLES_MANAGE', 'PAYMENTS_VIEW'],
      grants: [
        { permission: 'PAYMENTS_VIEW', canGrant: false },
        { permission: 'SYSTEM_UPDATE', canGrant: false },
        { permission: 'payments_edit', canGrant: false },
      ],
    });
    expect(result.permissions).toEqual(['PAYMENTS_VIEW', 'STAFF_VIEW', 'SYSTEM_UPDATE']);
    expect(result.grantable).toEqual([]);
  });

  it('doctor accounts get role ∪ grants as well', () => {
    const result = resolveEffective({ role: Role.DOCTOR, rolePermissions: ['REPORTS_DAILY'], grants: [{ permission: 'PATIENTS_VIEW', canGrant: false }] });
    expect(result.permissions).toEqual(['REPORTS_DAILY', 'PATIENTS_VIEW']);
  });

  it('role codes flagged can_grant are grantable too (union with grants, catalog order)', () => {
    const result = resolveEffective({
      role: Role.STAFF,
      rolePermissions: ['PAYMENTS_VIEW', 'PAYMENTS_EDIT'],
      roleGrantable: ['PAYMENTS_EDIT'],
      grants: [{ permission: 'PAYMENTS_CREATE', canGrant: true }],
    });
    expect(result.grantable).toEqual(['PAYMENTS_CREATE', 'PAYMENTS_EDIT']);
  });

  it('kiosk ignores role grantable', () => {
    expect(resolveEffective({ role: Role.KIOSK, rolePermissions: ['PAYMENTS_VIEW'], roleGrantable: ['PAYMENTS_VIEW'], grants: [] }).grantable).toEqual([]);
  });

  it('grantable only from canGrant grants', () => {
    const result = resolveEffective({
      role: Role.STAFF,
      rolePermissions: ['PAYMENTS_VIEW'],
      grants: [
        { permission: 'PAYMENTS_EDIT', canGrant: true },
        { permission: 'SYSTEM_UPDATE', canGrant: false },
        { permission: 'NOT_A_CODE', canGrant: true },
      ],
    });
    expect(result.permissions).toEqual(['PAYMENTS_VIEW', 'PAYMENTS_EDIT', 'SYSTEM_UPDATE']);
    expect(result.grantable).toEqual(['PAYMENTS_EDIT']);
  });
});

describe('hasAnyPermission', () => {
  it('super admin always passes', () => {
    expect(hasAnyPermission({ isSuperAdmin: true, permissions: [] }, ['SYSTEM_UPDATE'])).toBe(true);
  });

  it('any of the listed codes is enough', () => {
    const user = { isSuperAdmin: false, permissions: ['PAYMENTS_VIEW' as const] };
    expect(hasAnyPermission(user, ['REPORTS_DAILY', 'PAYMENTS_VIEW'])).toBe(true);
    expect(hasAnyPermission(user, ['REPORTS_DAILY'])).toBe(false);
    expect(hasAnyPermission(user, [])).toBe(false);
  });
});
