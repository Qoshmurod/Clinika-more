// Final fix wave (core): visit start/complete rights, signed day close, payment dayClosed, catalog labels, staff and
// doctor-profile rules, past-day ticket reissue — needs the demo seed and direct DB access for the earlier-day set-ups:
//   DATABASE_HOST=localhost DATABASE_PORT=5433 DATABASE_NAME=<db> node test/smoke/final-fix-core.smoke.mjs
// (API_BASE overrides http://localhost:4000/api/v1; DATABASE_USER / _PASSWORD come from the repo-root .env)
import ExcelJS from 'exceljs';
import { asUser, createPatient, expect, expectStatus, manager, pickServices, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const PASSWORD = 'Smoke2026x';
const round = (n) => Math.round(n * 100) / 100;
const METHODS = ['CASH', 'CARD', 'TRANSFER', 'CONTRACT'];
const shiftDay = (day, n) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const checkout = async (picks, { method = 'CASH', paidAmount } = {}) =>
  expectStatus(await ctx.reg.post('/registrations', {
    idempotencyKey: crypto.randomUUID(),
    patientId: ctx.patient.id,
    items: picks.map((p) => ({ serviceId: p.service.id, doctorId: p.doctor.id })),
    method,
    paidAmount: paidAmount ?? picks.reduce((sum, p) => sum + p.service.price, 0),
  }), 201, 'checkout').data;
const getPayment = async (id) => expectStatus(await ctx.sa.get(`/payments/${id}`), 200, 'payment').data;
const dayView = async (date = ctx.today) => expectStatus(await ctx.sa.get(`/day-close?date=${date}`), 200, 'day-close').data;
const dayPayment = (view, id) => view.payments.find((p) => p.paymentId === id);
const reopen = async (date) => {
  if ((await dayView(date)).closure) expectStatus(await ctx.sa.delete(`/day-close/${date}`), 200, `reopen ${date}`);
};
/** A staff account with exactly these codes (new role), as admin01 — "a user without permission X". */
const staffWith = async (permissions) => {
  const role = expectStatus(await ctx.sa.post('/roles', { name: `Smoke ${uid()}`, permissions }), 201, 'role').data;
  const login = `fix${uid()}`;
  const user = expectStatus(await ctx.sa.post('/users', { login, password: PASSWORD, role: 'STAFF', roleId: role.id, firstName: 'Fix', lastName: 'Smoke' }), 201, 'staff').data;
  ctx.cleanup.push(async () => {
    await ctx.sa.delete(`/users/${user.id}`);
    await ctx.sa.delete(`/roles/${role.id}`);
  });
  return { api: await asUser(login, PASSWORD), user };
};
const doctorApi = async (doctor) => {
  const login = expectStatus(await ctx.sa.get(`/users/${doctor.userId}`), 200, 'doctor user').data.login;
  return asUser(login);
};
/** Completes what the doctor has IN_PROGRESS today (left over by an interrupted run) so `start` is possible. */
const freeDoctor = async (doctorId) => {
  const busy = expectStatus(await ctx.sa.get(`/queues?doctorId=${doctorId}&status=IN_PROGRESS&limit=10`), 200, 'busy').data;
  for (const t of busy) expectStatus(await ctx.sa.post(`/queues/${t.id}/complete`, {}), 200, 'complete leftover');
};

/**
 * Moves a payment (created_at, every movement, its tickets) `days` back — "paid on an earlier day". Tickets get a fresh
 * number from that day's counter so the UNIQUE(queue_date, ticket_number) of the earlier day holds.
 */
const backdate = async (paymentId, days) => {
  await sql(`UPDATE payments SET created_at = created_at - make_interval(days => $2) WHERE id = $1`, [paymentId, days]);
  await sql(`UPDATE payment_transactions SET created_at = created_at - make_interval(days => $2) WHERE payment_id = $1`, [paymentId, days]);
  const day = shiftDay(ctx.today, -days);
  for (const t of await sql(`SELECT id, prefix FROM queue_tickets WHERE payment_id = $1`, [paymentId])) {
    const [{ last_number: n }] = await sql(
      `INSERT INTO queue_counters (queue_date, prefix, last_number) VALUES ($1, $2, 1)
       ON CONFLICT (branch_id, queue_date, prefix) DO UPDATE SET last_number = queue_counters.last_number + 1 RETURNING last_number`,
      [day, t.prefix],
    );
    await sql(`UPDATE queue_tickets SET queue_date = $2, sequence = $3, ticket_number = $4, created_at = created_at - make_interval(days => $5) WHERE id = $1`, [
      t.id, day, n, `${t.prefix}${n}`, days,
    ]);
  }
  return day;
};

const readDaySheet = async (buffer) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const rows = [];
  const totals = {};
  wb.worksheets[0].eachRow((row, idx) => {
    const v = row.values.slice(1);
    if (idx > 4 && typeof v[0] === 'number') rows.push({ receipt: v[1], service: v[4], method: v[6], amount: v[8] });
    else if (typeof v[0] === 'string' && v[0].endsWith(' jami')) totals[v[0]] = v[8];
  });
  return { rows, totals };
};

const scenarios = [
  ['login + fixtures', async () => {
    ctx.sa = await superAdmin();
    ctx.mgr = await manager(); // all codes, STAFF account
    ctx.reg = await registrar();
    ctx.cleanup = [];
    ctx.patient = await createPatient(ctx.reg);
    ctx.picks = await pickServices(ctx.reg, 2);
    ctx.today = expectStatus(await ctx.sa.get('/day-close'), 200, 'today').data.date;
    ctx.yesterday = shiftDay(ctx.today, -1);
    await reopen(ctx.today);
    await reopen(ctx.yesterday);
  }],

  // ── R1 ──
  ['R1: start/complete — APPOINTMENTS_MANAGE 403, another doctor 403, the ticket\'s doctor 200', async () => {
    const [a, b] = ctx.picks;
    const res = await checkout([a]);
    const ticket = res.tickets[0];
    await freeDoctor(a.doctor.id);
    const own = await doctorApi(a.doctor);
    const other = await doctorApi(b.doctor);
    expectStatus(await ctx.reg.post(`/queues/${ticket.id}/call`), 200, 'registrar calls');
    expectStatus(await ctx.reg.post(`/queues/${ticket.id}/start`), 403, 'registrar starts');
    expectStatus(await ctx.mgr.post(`/queues/${ticket.id}/start`), 403, 'manager (all codes) starts');
    expectStatus(await other.post(`/queues/${ticket.id}/start`), 403, 'another doctor starts');
    expectStatus(await own.post(`/queues/${ticket.id}/start`), 200, 'own doctor starts');
    expectStatus(await ctx.mgr.post(`/queues/${ticket.id}/complete`, {}), 403, 'manager completes');
    expectStatus(await other.post(`/queues/${ticket.id}/complete`, {}), 403, 'another doctor completes');
    const done = expectStatus(await own.post(`/queues/${ticket.id}/complete`, { diagnosis: 'smoke' }), 200, 'own doctor completes').data;
    expect(done.status === 'COMPLETED', 'completed', done.status);
  }],
  ['R1: super admin starts/completes any ticket; the desk keeps call/skip/requeue/cancel/transfer', async () => {
    const [a] = ctx.picks;
    const res = await checkout([a]);
    const ticket = res.tickets[0];
    await freeDoctor(a.doctor.id);
    expectStatus(await ctx.mgr.post(`/queues/${ticket.id}/call`), 200, 'manager calls');
    expectStatus(await ctx.sa.post(`/queues/${ticket.id}/start`), 200, 'super admin starts');
    expectStatus(await ctx.sa.post(`/queues/${ticket.id}/complete`, {}), 200, 'super admin completes');
    const second = (await checkout([a])).tickets[0];
    for (const step of ['call', 'skip', 'requeue']) expectStatus(await ctx.reg.post(`/queues/${second.id}/${step}`), 200, `registrar ${step}`);
    expectStatus(await ctx.reg.post(`/queues/${second.id}/cancel`, { reason: 'smoke' }), 200, 'registrar cancels');
  }],

  // ── M3 ──
  ['M3: APPOINTMENTS_MANAGE alone opens GET /queues and GET /queues/:id', async () => {
    const { api } = await staffWith(['APPOINTMENTS_MANAGE']);
    const list = expectStatus(await api.get('/queues?limit=5'), 200, 'list with MANAGE only');
    expect(Array.isArray(list.data), 'list', list.body);
    const ticket = (await checkout([ctx.picks[0]])).tickets[0];
    expectStatus(await api.get(`/queues/${ticket.id}`), 200, 'one with MANAGE only');
    const { api: none } = await staffWith(['PAYMENTS_VIEW']);
    expectStatus(await none.get('/queues?limit=5'), 403, 'without either code');
  }],

  // ── R2 + R4 ──
  ['R2: refund today of an earlier-day cash payment → signed CASH net, only net…0 lines', async () => {
    const [a] = ctx.picks;
    const res = await checkout([a], { method: 'CASH' });
    ctx.earlier = res.payment;
    await backdate(res.payment.id, 1);
    ctx.refund = Math.min(100000, res.payment.totalAmount);
    expectStatus(await ctx.mgr.post(`/payments/${res.payment.id}/refund`, { amount: ctx.refund, reason: 'Smoke: oldingi kun to‘lovini qaytarish' }), 200, 'refund today');
    const prev = dayPayment(await dayView(ctx.yesterday), res.payment.id);
    expect(prev?.dayByMethod.CASH === res.payment.totalAmount && prev.createdOnDay, 'yesterday: +paid', prev);
    const row = dayPayment(await dayView(), res.payment.id);
    expect(row && row.createdOnDay === false && row.dayByMethod.CASH === -ctx.refund && Object.keys(row.dayByMethod).length === 1, 'today: CASH = −refund', row);
    const line = (amount, extra = {}) => ({ date: ctx.today, items: [{ paymentId: res.payment.id, method: 'CASH', amount, ...extra }] });
    expectStatus(await ctx.sa.rawPost('/day-close/export', line(-ctx.refund)), 200, 'negative line = net accepted (draft export)');
    expectStatus(await ctx.sa.rawPost('/day-close/export', line(round(-ctx.refund / 2))), 200, 'part of the refund accepted');
    expectStatus(await ctx.sa.post('/day-close', line(1)), 400, 'positive line on a negative net');
    expectStatus(await ctx.sa.post('/day-close', line(-ctx.refund - 1)), 400, 'below the net');
    expectStatus(await ctx.sa.post('/day-close', line(-ctx.refund, { paymentItemId: row.items[0].paymentItemId })), 400, 'service line on a negative net');
  }],
  ['R4: dayClosed false while the days are open', async () => {
    ctx.fresh = (await checkout([ctx.picks[1]], { method: 'CARD' })).payment;
    expect((await getPayment(ctx.earlier.id)).dayClosed === false, 'earlier payment: open');
    expect((await getPayment(ctx.fresh.id)).dayClosed === false, 'today payment: open');
  }],
  ['R2: close today with every line at its net → closure = the day\'s cash net, the negative line is "Qaytarildi"', async () => {
    const view = await dayView();
    const lines = view.payments.flatMap((p) => METHODS.filter((m) => p.dayByMethod[m] !== undefined).map((m) => ({ paymentId: p.paymentId, method: m, amount: p.dayByMethod[m] })));
    const dashboard = expectStatus(await ctx.sa.get('/reports/dashboard'), 200, 'dashboard').data.today.revenue;
    const series = expectStatus(await ctx.sa.get(`/reports/revenue?period=daily&dateFrom=${ctx.today}&dateTo=${ctx.today}`), 200, 'revenue').data;
    const pointOf = (list) => list.find((p) => p.period === ctx.today) ?? list.at(-1);
    const point = pointOf(series);
    const c = expectStatus(await ctx.sa.post('/day-close', { date: ctx.today, items: lines, note: 'Smoke: imzolangan qoldiq' }), 201, 'close').data;
    expect(c.byMethod.CASH === dashboard.cash && c.byMethod.CARD === 0 && c.byMethod.TRANSFER === 0 && c.byMethod.CONTRACT === 0, 'byMethod = dashboard cash, other methods are not closed', { byMethod: c.byMethod, dashboard });
    expect(c.total === c.byMethod.CASH && c.byMethod.CASH === point.cash && dashboard.total === point.total, 'total = dashboard = revenue report', { total: c.total, dashboard, point });
    // confirmed cash moves to the card column of the Reports page; the dashboard keeps the real method (cash-confirmation.ts)
    const after = pointOf(expectStatus(await ctx.sa.get(`/reports/revenue?period=daily&dateFrom=${ctx.today}&dateTo=${ctx.today}`), 200, 'revenue after').data);
    expect(after.cash === 0 && after.card === round(point.card + point.cash) && after.total === point.total, 'confirmed cash is reported as card', { point, after });
    const dashboardAfter = expectStatus(await ctx.sa.get('/reports/dashboard'), 200, 'dashboard after').data.today.revenue;
    expect(dashboardAfter.cash === dashboard.cash && dashboardAfter.card === dashboard.card, 'dashboard unchanged by the close', { dashboard, dashboardAfter });
    const neg = c.items.find((i) => i.paymentId === ctx.earlier.id);
    expect(neg && neg.method === 'CASH' && neg.amount === -ctx.refund && neg.label === 'Qaytarildi', 'negative refund line stored', neg);
    const xlsx = await ctx.sa.rawPost('/day-close/export', { date: ctx.today, items: [] });
    expect(xlsx.status === 200, `closed export HTTP ${xlsx.status}`);
    const sheet = await readDaySheet(xlsx.buffer);
    expect(sheet.rows.some((r) => r.service === 'Qaytarildi' && r.amount === -ctx.refund), 'Excel prints the negative line', sheet.rows.filter((r) => r.amount < 0));
    expect(sheet.totals['Umumiy jami'] === c.total && sheet.totals['NAQD jami'] === c.byMethod.CASH, 'Excel totals signed', sheet.totals);
  }],
  ['R4: dayClosed true for a payment with a movement on the closed day; edit/delete/cancel still 409', async () => {
    expect((await getPayment(ctx.earlier.id)).dayClosed === true, 'refund day closed → earlier payment locked');
    const fresh = await getPayment(ctx.fresh.id);
    expect(fresh.dayClosed === true, 'created today → locked', fresh.dayClosed);
    const edit = expectStatus(await ctx.mgr.patch(`/payments/${ctx.fresh.id}`, { reason: 'Smoke: yopilgan kun', method: 'TRANSFER' }), 409, 'edit');
    expect(edit.error?.code === 'DAY_CLOSED', 'DAY_CLOSED', edit.error);
    // a payment of yesterday only (no movement today) stays editable
    const other = (await checkout([ctx.picks[1]], { method: 'CASH' })).payment;
    await backdate(other.id, 1);
    expect((await getPayment(other.id)).dayClosed === false, 'yesterday-only payment open');
    expectStatus(await ctx.sa.delete(`/day-close/${ctx.today}`), 200, 'reopen today');
    expect((await getPayment(ctx.fresh.id)).dayClosed === false, 'reopened → open again');
  }],

  // ── M5 ──
  ['M5: services edit of a payment on a past open day reissues tickets on that day, not today', async () => {
    const [a, b] = ctx.picks;
    const res = await checkout([a], { method: 'CASH' });
    const day = await backdate(res.payment.id, 1);
    const before = await getPayment(res.payment.id);
    expect(before.queueTickets.every((t) => t.queueDate === day), 'backdated tickets', before.queueTickets.map((t) => t.queueDate));
    const edited = expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, {
      reason: 'Smoke: o‘tgan kun xizmatlari',
      items: [a, b].map((p) => ({ serviceId: p.service.id, doctorId: p.doctor.id })),
    }), 200, 'edit services').data;
    const live = edited.queueTickets.filter((t) => t.status !== 'CANCELLED');
    expect(live.length === 2 && live.every((t) => t.queueDate === day), `new tickets on ${day}`, live.map((t) => [t.ticketNumber, t.queueDate]));
  }],

  // ── R5 ──
  ['R5: catalog has en/tr labels', async () => {
    const catalog = expectStatus(await ctx.reg.get('/permissions/catalog'), 200, 'catalog').data;
    expect(catalog.length > 0 && catalog.every((c) => c.labelEn?.trim() && c.labelTr?.trim()), 'labelEn / labelTr', catalog.slice(0, 2));
  }],

  // ── M2 ──
  ['M2: PATCH /users/:id with doctor fields needs DOCTORS_MANAGE; the room change is audited like PATCH /doctors/:id', async () => {
    const [a] = ctx.picks;
    const doctor = expectStatus(await ctx.sa.get(`/doctors/${a.doctor.id}`), 200, 'doctor').data;
    const { api } = await staffWith(['STAFF_VIEW', 'STAFF_MANAGE']);
    expectStatus(await api.patch(`/users/${doctor.userId}`, { doctor: { specialty: doctor.specialty, roomNumber: '999' } }), 403, 'STAFF_MANAGE only');
    expectStatus(await api.patch(`/users/${doctor.userId}`, { phone: doctor.user.phone }), 200, 'other fields stay STAFF_MANAGE');
    const room = `S${uid().slice(0, 3)}`;
    try {
      expectStatus(await ctx.sa.patch(`/users/${doctor.userId}`, { doctor: { specialty: doctor.specialty, roomNumber: room } }), 200, 'super admin');
      const audit = expectStatus(await ctx.sa.get(`/audit?module=doctors&entityId=${doctor.id}&limit=5`), 200, 'audit').data;
      expect(audit.some((r) => r.description === `Doctor room changed ${doctor.roomNumber} → ${room}`), 'room change audited (doctors module)', audit.map((r) => r.description));
    } finally {
      expectStatus(await ctx.sa.patch(`/doctors/${doctor.id}`, { roomNumber: doctor.roomNumber }), 200, 'restore room');
    }
  }],

  // ── M6 ──
  ['M6: super admin accounts (and their lastLoginAt) are hidden from non-super-admins', async () => {
    const admin = expectStatus(await ctx.sa.get('/users?role=SUPER_ADMIN&limit=5'), 200, 'sa list').data.find((u) => u.login === 'admin01');
    expect(admin?.lastLoginAt, 'super admin sees it', admin);
    const listed = expectStatus(await ctx.mgr.get('/users?role=SUPER_ADMIN&limit=5'), 200, 'manager list').data;
    expect(listed.length === 0, 'not in the list', listed);
    expectStatus(await ctx.mgr.get(`/users/${admin.id}`), 404, 'manager one');
    const self = expectStatus(await ctx.mgr.get('/users?search=manager01&limit=5'), 200, 'manager self').data.find((u) => u.login === 'manager01');
    expect(self?.lastLoginAt, 'other accounts keep it', self);
  }],

  // ── M8 ──
  ['M8: a NUL byte in a text field → 400 BAD_REQUEST (not 500)', async () => {
    const res = await ctx.reg.post('/patients', {
      firstName: 'O‘tkir',
      lastName: `Smoke${uid()}`,
      middleName: 'Smokovich',
      phone: `+99890${Math.floor(1_000_000 + Math.random() * 8_999_999)}`,
      birthDate: '1990-05-01',
      address: 'Toshkent sh.\u0000 Chilonzor',
      passport: 'AB1234567',
    });
    expect(res.status === 400 && res.error?.code === 'BAD_REQUEST', `HTTP ${res.status}`, res.body);
  }],

  ['cleanup', async () => {
    for (const fn of ctx.cleanup) await fn();
    await reopen(ctx.today);
  }],
];

await runScenarios('Final fix wave — core', scenarios, ctx);
