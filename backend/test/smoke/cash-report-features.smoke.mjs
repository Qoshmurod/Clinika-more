// Batch 1 (Tasks 1–6): account types, roles, permissions, delegation, audit visibility — needs the demo seed:
//   node test/smoke/cash-report-features.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { asUser, createPatient, expect, expectOk, expectStatus, loginSession, manager, pickServices, registrar, runScenarios, superAdmin, uid } from './lib.mjs';

const ctx = {};
const PASSWORD = 'Smoke2026x';
/** Codes the "Administrator" preset does not get: a super admin gives them one by one. */
const SEPARATE_CODES = ['PAYMENT_VALIDITY_SET', 'PAYMENTS_BACKDATE', 'DAY_REOPEN', 'QUEUE_RESTORE'];
/** Same set of permission codes, whatever the order (the catalog grows with new modules). */
const sameCodes = (a, b) => a.length === b.length && b.every((code) => a.includes(code));

const meOf = async (api) => expectStatus(await api.get('/auth/me'), 200, 'me').data;
const rowOf = async (api, login) => {
  const res = expectStatus(await api.get(`/permissions/users?search=${login}`), 200, 'permission users');
  const row = res.data.find((r) => r.login === login);
  expect(row, `permission row of ${login}`, res.data);
  return row;
};

await runScenarios(
  'Cash-report features — Batch 1: roles & permissions',
  [
    ['login: super admin, manager, registrar', async () => {
      ctx.sa = await superAdmin();
      ctx.mgr = await manager();
      ctx.reg = await registrar();
      ctx.saMe = await meOf(ctx.sa);
      ctx.mgrMe = await meOf(ctx.mgr);
      ctx.codes = expectStatus(await ctx.sa.get('/permissions/catalog'), 200, 'catalog').data.map((c) => c.code);
      expect(ctx.saMe.role === 'SUPER_ADMIN' && sameCodes(ctx.saMe.permissions, ctx.codes) && sameCodes(ctx.saMe.grantable, ctx.codes), 'admin01 is super admin', ctx.saMe);
    }],
    ['permission catalog: unique codes with sections and uz/ru/en/tr labels', async () => {
      const catalog = expectStatus(await ctx.reg.get('/permissions/catalog'), 200, 'catalog').data;
      expect(catalog.length >= 31 && new Set(catalog.map((c) => c.code)).size === catalog.length, 'unique codes', catalog.length);
      expect(catalog.every((c) => c.section && c.code && c.labelUz && c.labelRu && c.labelEn && c.labelTr), 'every code labelled in uz/ru/en/tr', catalog);
    }],
    ['registrar cannot open staff list (403)', async () => {
      expectStatus(await ctx.reg.get('/users'), 403, 'registrar /users');
      expectStatus(await ctx.reg.get('/audit'), 403, 'registrar /audit');
      expectStatus(await ctx.reg.get('/roles'), 403, 'registrar /roles');
      expectStatus(await ctx.reg.get('/permissions/users'), 403, 'registrar /permissions/users');
      expectStatus(await ctx.reg.get('/payments?limit=1'), 200, 'registrar /payments');
    }],
    ['super admin creates role "Kassir" with PAYMENTS_VIEW and assigns to a new staff → GET /payments 200, GET /users 403', async () => {
      ctx.roleName = `Kassir ${uid()}`;
      const role = expectStatus(await ctx.sa.post('/roles', { name: ctx.roleName, description: 'smoke', permissions: ['PAYMENTS_VIEW'] }), 201, 'create role').data;
      expect(role.permissions.join() === 'PAYMENTS_VIEW' && role.userCount === 0 && role.isSystem === false, 'role view', role);
      ctx.roleId = role.id;
      expectStatus(await ctx.sa.post('/roles', { name: ctx.roleName.toUpperCase(), permissions: [] }), 409, 'duplicate role name (case-insensitive)');
      expectStatus(await ctx.mgr.post('/roles', { name: `x${uid()}`, permissions: [] }), 403, 'manager creates role');

      ctx.kassirLogin = `kassir${uid()}`;
      const user = expectStatus(await ctx.sa.post('/users', {
        login: ctx.kassirLogin, password: PASSWORD, role: 'STAFF', roleId: ctx.roleId, firstName: 'Kassir', lastName: 'Smoke',
      }), 201, 'create staff').data;
      expect(user.roleId === ctx.roleId && user.roleName === ctx.roleName, 'role assigned', user);
      ctx.kassirId = user.id;
      ctx.kassir = await asUser(ctx.kassirLogin, PASSWORD);
      expectStatus(await ctx.kassir.get('/payments?limit=1'), 200, 'kassir /payments');
      expectStatus(await ctx.kassir.get('/users'), 403, 'kassir /users');
      expectStatus(await ctx.kassir.post('/payments/00000000-0000-4000-8000-000000000000/refund', { reason: 'smoke' }), 403, 'kassir refund');
      const roles = expectStatus(await ctx.sa.get('/roles'), 200, 'roles').data;
      expect(roles.find((r) => r.id === ctx.roleId)?.userCount === 1, 'userCount 1', roles);
    }],
    ['GET /auth/me returns permissions and roleName', async () => {
      const me = await meOf(ctx.kassir);
      expect(me.role === 'STAFF' && me.roleId === ctx.roleId && me.roleName === ctx.roleName, 'role fields', me);
      expect(me.permissions.join() === 'PAYMENTS_VIEW' && me.grantable.length === 0, 'effective permissions', me);
      expect(ctx.mgrMe.roleName === 'Administrator' && sameCodes(ctx.mgrMe.permissions, ctx.codes.filter((c) => !SEPARATE_CODES.includes(c))), 'manager01 = Administrator', ctx.mgrMe);
      expect(ctx.mgrMe.grantable.join() === 'PAYMENTS_EDIT', 'manager01 may grant PAYMENTS_EDIT only', ctx.mgrMe.grantable);
      const session = await loginSession(ctx.kassirLogin, PASSWORD);
      expect(session.user.permissions.join() === 'PAYMENTS_VIEW' && session.user.roleName === ctx.roleName, 'login user view', session.user);
    }],
    ['manager01 grants PAYMENTS_EDIT to the new staff (200) but cannot send canGrant (403)', async () => {
      const row = expectStatus(await ctx.mgr.put(`/permissions/users/${ctx.kassirId}`, { permission: 'PAYMENTS_EDIT', enabled: true }), 200, 'delegate grant').data;
      expect(row.grants.length === 1 && row.grants[0].permission === 'PAYMENTS_EDIT' && row.grants[0].canGrant === false, 'grant row', row);
      // M4: a delegate sees only the codes they may grant — the role's PAYMENTS_VIEW is hidden from manager01
      expect(row.rolePermissions.length === 0 && row.roleName === ctx.roleName, 'role part of the row filtered to grantable', row);
      const full = await rowOf(ctx.sa, ctx.kassirLogin);
      expect(full.rolePermissions.join() === 'PAYMENTS_VIEW' && full.grants.length === 1, 'super admin sees the whole row', full);
      const seen = await rowOf(ctx.mgr, ctx.kassirLogin);
      expect(seen.rolePermissions.length === 0 && seen.grants.map((g) => g.permission).join() === 'PAYMENTS_EDIT', 'GET /permissions/users filtered for the delegate', seen);
      expectStatus(await ctx.mgr.put(`/permissions/users/${ctx.kassirId}`, { permission: 'PAYMENTS_EDIT', enabled: true, canGrant: true }), 403, 'delegate canGrant');
      expectStatus(await ctx.mgr.put(`/permissions/users/${ctx.kassirId}`, { permission: 'SYSTEM_UPDATE', enabled: true }), 403, 'delegate non-grantable code');
      expectStatus(await ctx.mgr.put(`/permissions/users/${ctx.mgrMe.id}`, { permission: 'PAYMENTS_EDIT', enabled: false }), 403, 'delegate own grant');
      const me = await meOf(ctx.kassir);
      expect(me.permissions.join() === 'PAYMENTS_VIEW,PAYMENTS_EDIT', 'grant effective on the next request', me.permissions);
      // the refund endpoint is now reachable (404 = past the guard, the payment does not exist)
      expectStatus(await ctx.kassir.post('/payments/00000000-0000-4000-8000-000000000000/refund', { reason: 'smoke' }), 404, 'kassir refund after grant');
    }],
    ['a grant with canGrant is the super admin\'s: delegate cannot change it', async () => {
      expectOk(await ctx.sa.put(`/permissions/users/${ctx.kassirId}`, { permission: 'PAYMENTS_EDIT', enabled: true, canGrant: true }), 'super admin canGrant');
      expect((await meOf(ctx.kassir)).grantable.join() === 'PAYMENTS_EDIT', 'kassir may now grant PAYMENTS_EDIT');
      expectStatus(await ctx.mgr.put(`/permissions/users/${ctx.kassirId}`, { permission: 'PAYMENTS_EDIT', enabled: false }), 403, 'delegate revokes canGrant grant');
      const row = expectStatus(await ctx.sa.put(`/permissions/users/${ctx.kassirId}`, { permission: 'PAYMENTS_EDIT', enabled: false }), 200, 'super admin revoke').data;
      expect(row.grants.length === 0, 'revoked', row);
      const kiosk = expectStatus(await ctx.sa.get('/users?role=KIOSK&limit=1'), 200, 'kiosk users').data[0];
      expectStatus(await ctx.sa.put(`/permissions/users/${kiosk.id}`, { permission: 'SYSTEM_UPDATE', enabled: true }), 400, 'grant to KIOSK');
      expectStatus(await ctx.sa.put(`/permissions/users/${ctx.saMe.id}`, { permission: 'SYSTEM_UPDATE', enabled: true }), 400, 'grant to SUPER_ADMIN');
    }],
    ['grant / revoke are audited', async () => {
      const res = expectStatus(await ctx.sa.get(`/audit?module=permissions&entityId=${ctx.kassirId}&limit=10`), 200, 'audit').data;
      const actions = res.map((a) => a.action);
      expect(actions.includes('GRANT') && actions.includes('REVOKE'), 'GRANT and REVOKE rows', actions);
    }],
    ['manager01 cannot reset a password (403)', async () => {
      expectStatus(await ctx.mgr.post(`/users/${ctx.kassirId}/reset-password`, { newPassword: 'Reset2026x' }), 403, 'manager reset-password');
      expectStatus(await ctx.mgr.get(`/users/${ctx.kassirId}`), 200, 'manager reads staff');
    }],
    ['staff manager rules: no super admin accounts, no roleId, no type change over a role', async () => {
      expectStatus(await ctx.mgr.post('/users', { login: `sa${uid()}`, password: PASSWORD, role: 'SUPER_ADMIN', firstName: 'X', lastName: 'Y' }), 403, 'manager creates SUPER_ADMIN');
      // super admin accounts do not exist for others: 404, not 403
      expectStatus(await ctx.mgr.patch(`/users/${ctx.saMe.id}`, { firstName: 'Hack' }), 404, 'manager edits super admin');
      expectStatus(await ctx.mgr.patch(`/users/${ctx.kassirId}`, { roleId: null }), 403, 'manager clears roleId');
      expectStatus(await ctx.mgr.patch(`/users/${ctx.kassirId}`, { roleId: ctx.roleId, phone: '+998901234567' }), 200, 'manager re-sends the same roleId');
      expectStatus(await ctx.sa.patch(`/users/${ctx.kassirId}`, { role: 'KIOSK', roleId: ctx.roleId }), 400, 'roleId on KIOSK');
      expectStatus(await ctx.mgr.patch(`/users/${ctx.kassirId}`, { role: 'KIOSK' }), 403, 'manager changes the type of a user with a role');
    }],
    ['audit log is super admin only; super admin rows are hidden from others', async () => {
      const q = `?userId=${ctx.saMe.id}&limit=1`;
      // admin01 did plenty above (role create, user create, grants) and logged in
      expect(expectStatus(await ctx.sa.get(`/audit${q}`), 200, 'sa audit').meta.total > 0, 'super admin sees own rows');
      // no permission code opens the audit log — not even the Administrator preset
      expectStatus(await ctx.mgr.get(`/audit${q}`), 403, 'manager audit');
      expectStatus(await ctx.mgr.get('/reports/export/audit?format=xlsx'), 403, 'manager exports audit');
      expectStatus(await ctx.sa.get('/reports/export/audit?format=xlsx'), 200, 'super admin exports audit');
      expect(!ctx.mgrMe.permissions.includes('AUDIT_VIEW'), 'manager has no AUDIT_VIEW', ctx.mgrMe.permissions);
      expect(expectStatus(await ctx.sa.get(`/login-history${q}`), 200, 'sa logins').meta.total > 0, 'super admin sees own logins');
      expect(expectStatus(await ctx.mgr.get(`/login-history${q}`), 200, 'manager logins').meta.total === 0, 'manager sees no super admin logins');
      // a super admin account does not exist for others: its per-user history and the account itself are 404
      expectStatus(await ctx.mgr.get(`/users/${ctx.saMe.id}/login-history?limit=1`), 404, 'manager user logins');
      expectStatus(await ctx.mgr.get(`/users/${ctx.saMe.id}`), 404, 'manager opens super admin');
      const staff = expectStatus(await ctx.mgr.get('/users?limit=100'), 200, 'manager staff list').data;
      expect(!staff.some((u) => u.role === 'SUPER_ADMIN'), 'staff list without super admins', staff.map((u) => u.role));
      expect(expectStatus(await ctx.sa.get('/profile/login-history?limit=1'), 200, 'own history').meta.total > 0, 'own history unfiltered');
      // staff actions stay visible to the super admin
      expect(expectStatus(await ctx.sa.get(`/audit?userId=${ctx.mgrMe.id}&limit=1`), 200, 'manager rows for sa').meta.total > 0, 'staff rows visible');
      expectStatus(await ctx.sa.put(`/permissions/users/${ctx.kassirId}`, { permission: 'AUDIT_VIEW', enabled: true }), 400, 'AUDIT_VIEW is no longer a code');
    }],
    ['reports: revenue period needs its own permission; exports need the page permission', async () => {
      const role = expectStatus(await ctx.sa.patch(`/roles/${ctx.roleId}`, { permissions: ['PAYMENTS_VIEW', 'REPORTS_DAILY', 'REPORTS_EXPORT'] }), 200, 'extend role').data;
      expect(role.permissions.length === 3, 'role updated', role);
      expectStatus(await ctx.kassir.get('/reports/revenue?period=daily'), 200, 'daily revenue');
      expectStatus(await ctx.kassir.get('/reports/revenue?period=monthly'), 403, 'monthly revenue');
      expectStatus(await ctx.kassir.get('/reports/dashboard'), 200, 'dashboard');
      expectStatus(await ctx.kassir.get('/reports/export/payments?format=xlsx'), 200, 'export payments');
      expectStatus(await ctx.kassir.get('/reports/export/audit?format=xlsx'), 403, 'export audit (super admin only)');
      expectStatus(await ctx.kassir.get('/reports/export/login-history?format=xlsx'), 403, 'export login-history without STAFF_VIEW');
      expectStatus(await ctx.kassir.get('/reports/export/patients?format=xlsx'), 403, 'export patients without PATIENTS_VIEW');
      expectOk(await ctx.sa.put(`/permissions/users/${ctx.kassirId}`, { permission: 'PATIENTS_VIEW', enabled: true }), 'grant PATIENTS_VIEW');
      try {
        expectStatus(await ctx.kassir.get('/reports/export/patients?format=xlsx'), 200, 'export patients with PATIENTS_VIEW');
      } finally {
        expectOk(await ctx.sa.put(`/permissions/users/${ctx.kassirId}`, { permission: 'PATIENTS_VIEW', enabled: false }), 'revoke PATIENTS_VIEW');
      }
    }],
    ['package contract cancel: draft needs PAYMENTS_CREATE, active needs PAYMENTS_EDIT', async () => {
      const patient = await createPatient(ctx.reg);
      const [pick] = await pickServices(ctx.reg, 1);
      const draft = () =>
        ctx.reg.post('/patient-contracts', { patientId: patient.id, diagnosis: 'Smoke: bekor qilish ruxsatlari', items: [{ serviceId: pick.service.id, quantity: 1 }] });
      const active = expectStatus(await draft(), 201, 'draft A').data;
      expectStatus(await ctx.reg.post(`/patient-contracts/${active.id}/activate`, {}), 200, 'activate');
      const pending = expectStatus(await draft(), 201, 'draft B').data;
      // kassir: PAYMENTS_VIEW only → the guard stops both
      expectStatus(await ctx.kassir.post(`/patient-contracts/${active.id}/cancel`, { reason: 'smoke' }), 403, 'cancel without either code');
      expectStatus(await ctx.reg.post(`/patient-contracts/${active.id}/cancel`, { reason: 'smoke' }), 403, 'registrar cancels active');
      expectOk(await ctx.sa.put(`/permissions/users/${ctx.kassirId}`, { permission: 'PAYMENTS_EDIT', enabled: true }), 'grant PAYMENTS_EDIT');
      // without this code money is limited to the user's own departments, and other contracts are "not found"
      expectStatus(await ctx.kassir.post(`/patient-contracts/${active.id}/cancel`, { reason: 'smoke' }), 404, "outside the user's departments");
      expectOk(await ctx.sa.put(`/permissions/users/${ctx.kassirId}`, { permission: 'PAYMENTS_VIEW_ALL', enabled: true }), 'grant PAYMENTS_VIEW_ALL');
      try {
        expectStatus(await ctx.kassir.post(`/patient-contracts/${pending.id}/cancel`, { reason: 'smoke' }), 403, 'PAYMENTS_EDIT cancels draft');
        const res = expectStatus(await ctx.kassir.post(`/patient-contracts/${active.id}/cancel`, { reason: 'smoke' }), 200, 'PAYMENTS_EDIT cancels active');
        expect(res.data.status === 'CANCELLED', 'active contract cancelled', res.data.status);
      } finally {
        expectOk(await ctx.sa.put(`/permissions/users/${ctx.kassirId}`, { permission: 'PAYMENTS_VIEW_ALL', enabled: false }), 'revoke PAYMENTS_VIEW_ALL');
        expectOk(await ctx.sa.put(`/permissions/users/${ctx.kassirId}`, { permission: 'PAYMENTS_EDIT', enabled: false }), 'revoke PAYMENTS_EDIT');
        expectOk(await ctx.sa.put(`/permissions/users/${ctx.kassirId}`, { permission: 'PAYMENTS_VIEW_ALL', enabled: false }), 'revoke PAYMENTS_VIEW_ALL');
      }
      expectStatus(await ctx.reg.post(`/patient-contracts/${pending.id}/cancel`, { reason: 'smoke' }), 200, 'registrar cancels draft');
    }],
    ['doctor: own queue only; PATIENTS_VIEW grant opens all patients (D17)', async () => {
      const doc = await asUser('doctor01');
      expectStatus(await doc.get('/patients'), 403, 'doctor /patients');
      expectStatus(await doc.get('/queues/my'), 200, 'doctor /queues/my');
      const me = await meOf(doc);
      const list = expectStatus(await doc.get('/queues?limit=100'), 200, 'doctor /queues').data;
      expect(me.doctor?.id && list.every((t) => t.doctorId === me.doctor.id), 'only own tickets', list.map((t) => t.doctorId));
      expectOk(await ctx.sa.put(`/permissions/users/${me.id}`, { permission: 'PATIENTS_VIEW', enabled: true }), 'grant doctor');
      try {
        expectStatus(await doc.get('/patients?limit=1'), 200, 'doctor /patients with grant');
      } finally {
        expectOk(await ctx.sa.put(`/permissions/users/${me.id}`, { permission: 'PATIENTS_VIEW', enabled: false }), 'revoke doctor');
      }
      expectStatus(await doc.get('/patients'), 403, 'doctor /patients after revoke');
    }],
    ['deleting a role leaves its users without it', async () => {
      expectStatus(await ctx.sa.delete(`/roles/${ctx.roleId}`), 200, 'delete role');
      const me = await meOf(ctx.kassir);
      expect(me.roleId === null && me.roleName === null && me.permissions.length === 0, 'no role', me);
      expectStatus(await ctx.kassir.get('/payments?limit=1'), 403, 'kassir /payments after role delete');
    }],
    ['type change to KIOSK drops role and direct grants (audited); staff manager blocked while they exist', async () => {
      expectOk(await ctx.sa.put(`/permissions/users/${ctx.kassirId}`, { permission: 'SYSTEM_UPDATE', enabled: true }), 'grant SYSTEM_UPDATE');
      expectStatus(await ctx.mgr.patch(`/users/${ctx.kassirId}`, { role: 'KIOSK' }), 403, 'manager changes the type of a user with grants');
      const kiosk = expectStatus(await ctx.sa.patch(`/users/${ctx.kassirId}`, { role: 'KIOSK' }), 200, 'super admin → KIOSK').data;
      expect(kiosk.role === 'KIOSK' && kiosk.roleId === null && kiosk.permissions.length === 0, 'kiosk without permissions', kiosk);
      expectStatus(await ctx.sa.patch(`/users/${ctx.kassirId}`, { role: 'STAFF' }), 200, 'back to STAFF');
      const row = await rowOf(ctx.sa, ctx.kassirLogin);
      expect(row.roleId === null && row.grants.length === 0, 'grants were dropped, not just hidden', row);
      const audit = expectStatus(await ctx.sa.get(`/audit?module=permissions&action=REVOKE&entityId=${ctx.kassirId}&limit=5`), 200, 'audit').data;
      expect(audit.some((a) => a.description?.startsWith('Direct permissions removed')), 'drop audited', audit.map((a) => a.description));
      // no role, no grants → the type is the manager's to change again
      expectStatus(await ctx.mgr.patch(`/users/${ctx.kassirId}`, { role: 'KIOSK' }), 200, 'manager changes the type of a plain user');
      expectStatus(await ctx.sa.delete(`/users/${ctx.kassirId}`), 200, 'deactivate smoke user');
    }],
  ],
  ctx,
);
