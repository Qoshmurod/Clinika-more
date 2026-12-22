// Stream C (Tasks 18–19): contact panel settings and the update-status API — needs the demo seed:
//   node test/smoke/system-stream.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
// Run the backend with UPDATE_STATE_DIR pointing at a missing folder (the default dev folder has no agent state).
import { expect, expectStatus, manager, registrar, runScenarios, superAdmin } from './lib.mjs';

const ctx = {};

await runScenarios(
  'Stream C — contact panel & system update',
  [
    ['login: super admin, manager, registrar', async () => {
      ctx.sa = await superAdmin();
      ctx.mgr = await manager();
      ctx.reg = await registrar();
    }],
    ['super admin saves contactPanel; GET /settings returns it', async () => {
      ctx.before = expectStatus(await ctx.sa.get('/settings'), 200, 'settings').data.contactPanel;
      expect(ctx.before && typeof ctx.before.enabled === 'boolean', 'default contactPanel present', ctx.before);
      const panel = { enabled: true, telegram: '@klinika', instagram: '@klinika.uz', phone: '+998 71 200 00 00', text: 'Texnik yordam: 24/7' };
      expectStatus(await ctx.sa.patch('/settings', { contactPanel: panel }), 200, 'patch');
      for (const api of [ctx.sa, ctx.reg]) {
        const got = expectStatus(await api.get('/settings'), 200, 'get settings').data.contactPanel;
        expect(Object.keys(panel).every((k) => got[k] === panel[k]), 'contactPanel round-trips', got);
      }
      expectStatus(await ctx.sa.patch('/settings', { contactPanel: ctx.before }), 200, 'restore');
    }],
    ['manager01 PATCH /settings → 403', async () => {
      expectStatus(await ctx.mgr.patch('/settings', { contactPanel: { enabled: true, telegram: '', instagram: '', phone: '', text: 'x' } }), 403, 'manager patch');
    }],
    ['121-char text → 400', async () => {
      const panel = { enabled: true, telegram: '', instagram: '', phone: '', text: 'x'.repeat(121) };
      expectStatus(await ctx.sa.patch('/settings', { contactPanel: panel }), 400, 'too long');
    }],
    ['GET /system/update without agent → supported=false', async () => {
      const res = expectStatus(await ctx.sa.get('/system/update'), 200, 'status').data;
      expect(res.supported === false && res.available === false && Array.isArray(res.commits), 'unsupported shape', res);
      expectStatus(await ctx.reg.get('/system/update'), 403, 'registrar has no SYSTEM_UPDATE');
    }],
    ['POST /system/update without agent → 409 UPDATE_AGENT_MISSING', async () => {
      const res = expectStatus(await ctx.sa.post('/system/update'), 409, 'request');
      expect(JSON.stringify(res.body).includes('UPDATE_AGENT_MISSING'), 'code', res.body);
      expectStatus(await ctx.reg.post('/system/update'), 403, 'registrar post');
    }],
  ],
  ctx,
);
