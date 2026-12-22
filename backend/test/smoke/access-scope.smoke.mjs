// Data visibility of a department-limited employee: package contracts, patient history, queue report, settings,
// ticket restore and live socket events. Needs the demo seed:
//   node test/smoke/access-scope.smoke.mjs        (API_BASE as in lib.mjs)
import { io } from 'socket.io-client';
import { API, asUser, createPatient, expect, expectStatus, pickServices, runScenarios, superAdmin, uid } from './lib.mjs';

const WS_URL = `${API.replace(/\/api\/v\d+\/?$/, '')}/realtime`;
const PASSWORD = 'Smoke12345';
const ctx = {};

const grant = async (userId, codes, enabled = true) => {
  for (const permission of codes) {
    expectStatus(await ctx.sa.put(`/permissions/users/${userId}`, { permission, enabled }), 200, `${enabled ? 'grant' : 'revoke'} ${permission}`);
  }
};

const createStaff = async (codes, paymentDepartmentIds = []) => {
  const login = `scope-${uid()}`;
  const user = expectStatus(await ctx.sa.post('/users', {
    login, password: PASSWORD, role: 'STAFF', firstName: 'Scope', lastName: 'Smoke', phone: '+998901234567', paymentDepartmentIds,
  }), 201, 'create staff').data;
  await grant(user.id, codes);
  return { id: user.id, login, api: await asUser(login, PASSWORD) };
};

const contractOf = async (picks) => {
  const draft = expectStatus(await ctx.sa.post('/patient-contracts', {
    patientId: ctx.patient.id,
    diagnosis: 'Smoke',
    items: picks.map((p) => ({ serviceId: p.service.id, quantity: 2, doctorId: p.doctor.id })),
  }), 201, 'draft').data;
  return expectStatus(await ctx.sa.post(`/patient-contracts/${draft.id}/activate`, {
    initialPayment: { amount: draft.totalAmount, method: 'CASH' },
  }), 200, 'activate').data;
};

const checkout = async (pick) => expectStatus(await ctx.sa.post('/registrations', {
  idempotencyKey: crypto.randomUUID(),
  patientId: ctx.patient.id,
  items: [{ serviceId: pick.service.id, doctorId: pick.doctor.id }],
  method: 'CASH',
  paidAmount: pick.service.price,
}), 201, 'checkout').data;

const useBody = (contract, pick) => ({ idempotencyKey: crypto.randomUUID(), items: [{ contractItemId: contract.items[0].id, doctorId: pick.doctor.id }] });

const connect = (token) =>
  new Promise((resolve, reject) => {
    const socket = io(WS_URL, { auth: { token }, transports: ['websocket'], reconnection: false });
    socket.events = [];
    socket.onAny((event, payload) => socket.events.push({ event, payload }));
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
const settle = () => new Promise((r) => setTimeout(r, 500));

await runScenarios('Department-limited access', [
  ['fixtures: a cashier limited to one department', async () => {
    ctx.sa = await superAdmin();
    [ctx.a, ctx.b] = await pickServices(ctx.sa, 2);
    ctx.patient = await createPatient(ctx.sa);
    ctx.limited = await createStaff(
      ['PAYMENTS_VIEW', 'PAYMENTS_CREATE', 'PAYMENTS_EDIT', 'PATIENTS_VIEW', 'REPORTS_DAILY', 'REPORTS_EXPORT', 'QUEUE_RESTORE'],
      [ctx.a.department],
    );
    ctx.own = await contractOf([ctx.a]);
    ctx.other = await contractOf([ctx.b]);
    ctx.mixed = await contractOf([ctx.a, ctx.b]);
    ctx.payA = await checkout(ctx.a);
    ctx.payB = await checkout(ctx.b);
  }],
  ['contract list: only contracts with own services', async () => {
    const list = expectStatus(await ctx.limited.api.get(`/patient-contracts?patientId=${ctx.patient.id}`), 200, 'list');
    const ids = list.data.map((c) => c.id).sort();
    expect(ids.join() === [ctx.own.id, ctx.mixed.id].sort().join(), 'own + mixed only', ids);
    expect(list.meta.total === 2, 'total matches', list.meta);
    const mixed = list.data.find((c) => c.id === ctx.mixed.id);
    expect(mixed.totalAmount === ctx.a.service.price * 2 && mixed.paidAmount === ctx.a.service.price * 2, 'own share of the money', mixed);
    expect(mixed.totalUnits === 2, 'own units', mixed);
  }],
  ['contract details and PDF', async () => {
    const api = ctx.limited.api;
    expectStatus(await api.get(`/patient-contracts/${ctx.own.id}`), 200, 'own');
    expectStatus(await api.raw(`/patient-contracts/${ctx.own.id}/pdf`), 200, 'own pdf');
    expectStatus(await api.get(`/patient-contracts/${ctx.other.id}`), 404, 'other');
    expectStatus(await api.get(`/patient-contracts/${ctx.other.id}/pdf`), 404, 'other pdf');
    const mixed = expectStatus(await api.get(`/patient-contracts/${ctx.mixed.id}`), 200, 'mixed').data;
    expect(mixed.items.length === 1 && mixed.items[0].serviceId === ctx.a.service.id, 'own line only', mixed.items);
    expect(mixed.payment.items.length === 1 && mixed.payment.totalAmount === ctx.a.service.price * 2, 'own payment share', mixed.payment);
    expect(mixed.scopedPartial === true, 'marked as partial');
    expectStatus(await api.get(`/patient-contracts/${ctx.mixed.id}/pdf`), 403, 'mixed pdf');
  }],
  ['contract writes: 404 outside the departments, 403 on a mixed contract', async () => {
    const api = ctx.limited.api;
    for (const [contract, status] of [[ctx.other, 404], [ctx.mixed, 403]]) {
      const at = `/patient-contracts/${contract.id}`;
      expectStatus(await api.patch(at, { diagnosis: 'x' }), status, 'update');
      expectStatus(await api.post(`${at}/activate`, {}), status, 'activate');
      expectStatus(await api.post(`${at}/pay`, { amount: 1000, method: 'CASH' }), status, 'pay');
      expectStatus(await api.post(`${at}/use`, useBody(contract, ctx.a)), status, 'use');
      expectStatus(await api.post(`${at}/cancel`, { reason: 'smoke' }), status, 'cancel');
      expectStatus(await api.post(`${at}/refund`, { method: 'CASH', reason: 'smoke' }), status, 'refund');
    }
    const draft = (pick) => ({ patientId: ctx.patient.id, diagnosis: 'x', items: [{ serviceId: pick.service.id, quantity: 1 }] });
    expectStatus(await api.post('/patient-contracts', draft(ctx.b)), 403, 'create with a foreign service');
    const own = expectStatus(await api.post('/patient-contracts', draft(ctx.a)), 201, 'create own').data;
    expectStatus(await api.patch(`/patient-contracts/${own.id}`, { items: draft(ctx.b).items }), 403, 'swap in a foreign service');
    expectStatus(await api.post(`/patient-contracts/${own.id}/cancel`, { reason: 'smoke' }), 200, 'cancel own draft');
    expectStatus(await api.post(`/patient-contracts/${ctx.own.id}/use`, useBody(ctx.own, ctx.a)), 201, 'use own');
  }],
  ['patient history: payments follow the payment permissions', async () => {
    const at = `/patients/${ctx.patient.id}/history`;
    const mine = expectStatus(await ctx.limited.api.get(at), 200, 'limited').data.payments;
    expect(mine.some((p) => p.id === ctx.payA.payment.id), 'own payment is listed', mine.length);
    expect(!mine.some((p) => p.id === ctx.payB.payment.id), 'foreign payment is hidden');
    expect(mine.every((p) => p.items.every((i) => i.departmentId === ctx.a.department)), 'only own lines');
    const all = expectStatus(await ctx.sa.get(at), 200, 'super admin').data.payments;
    expect([ctx.payA, ctx.payB].every((x) => all.some((p) => p.id === x.payment.id)), 'super admin sees everything');
    const viewer = await createStaff(['PATIENTS_VIEW']);
    expect(expectStatus(await viewer.api.get(at), 200, 'viewer').data.payments.length === 0, 'no payments without PAYMENTS_VIEW');
  }],
  ['queue report and its export: own departments only', async () => {
    const mine = expectStatus(await ctx.limited.api.get('/reports/queues?limit=100'), 200, 'limited');
    expect(mine.data.items.length > 0 && mine.data.items.every((t) => t.departmentId === ctx.a.department), 'own tickets only', mine.data.items?.length);
    const all = expectStatus(await ctx.sa.get('/reports/queues?limit=100'), 200, 'super admin');
    expect(mine.meta.total < all.meta.total, 'total is limited', [mine.meta.total, all.meta.total]);
    expectStatus(await ctx.limited.api.raw('/reports/export/queues?format=xlsx'), 200, 'export');
  }],
  ['a ticket of a refunded payment cannot be restored', async () => {
    const ticket = ctx.payB.tickets[0];
    expectStatus(await ctx.sa.post(`/payments/${ctx.payB.payment.id}/refund`, { reason: 'smoke refund' }), 200, 'refund');
    expectStatus(await ctx.sa.post(`/queues/${ticket.id}/restore`), 409, 'restore after refund');
    const paid = ctx.payA.tickets[0];
    expectStatus(await ctx.sa.post(`/queues/${paid.id}/cancel`, { reason: 'smoke' }), 200, 'cancel ticket');
    expectStatus(await ctx.sa.post(`/queues/${paid.id}/restore`), 200, 'restore a paid ticket');
  }],
  ['a ticket of a cancelled contract cannot be restored', async () => {
    const used = expectStatus(await ctx.sa.post(`/patient-contracts/${ctx.other.id}/use`, useBody(ctx.other, ctx.b)), 201, 'use').data;
    expectStatus(await ctx.sa.post(`/patient-contracts/${ctx.other.id}/cancel`, { reason: 'smoke' }), 200, 'cancel contract');
    expectStatus(await ctx.sa.post(`/queues/${used.tickets[0].id}/restore`), 409, 'restore');
  }],
  ['settings: internal values are for super admins', async () => {
    const mine = expectStatus(await ctx.limited.api.get('/settings'), 200, 'limited').data;
    expect(mine.contactPanel && mine.hospitalName, 'what the pages need', mine);
    expect(!('requisites' in mine) && !('suspiciousActionAlerts' in mine) && !('reagentTwoPersonControl' in mine), 'no internal values', Object.keys(mine));
    expect('requisites' in expectStatus(await ctx.sa.get('/settings'), 200, 'super admin').data, 'super admin gets all');
  }],
  ['live events stop as soon as a permission or the account is taken away', async () => {
    const socket = await connect(ctx.limited.api.token);
    await settle();
    await checkout(ctx.a);
    await settle();
    expect(socket.events.some((e) => e.event === 'payment:updated'), 'hears payments first', socket.events);
    await grant(ctx.limited.id, ['PAYMENTS_VIEW'], false);
    socket.events.length = 0;
    await checkout(ctx.a);
    await settle();
    expect(!socket.events.some((e) => e.event === 'payment:updated'), 'no payments after the revoke', socket.events);
    expect(socket.connected, 'still connected');
    await grant(ctx.limited.id, ['PAYMENTS_VIEW']);
    await checkout(ctx.a);
    await settle();
    expect(socket.events.some((e) => e.event === 'payment:updated'), 'hears payments again', socket.events);
    expectStatus(await ctx.sa.delete(`/users/${ctx.limited.id}`), 200, 'deactivate');
    await settle();
    expect(!socket.connected, 'disconnected');
    socket.close();
  }],
], ctx);
process.exit();
