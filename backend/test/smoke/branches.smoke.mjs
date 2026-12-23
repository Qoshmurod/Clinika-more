// Branch isolation. Opens two branches with their own staff, works in both and checks that nothing crosses the border:
// every GET route of the API is read inside one branch and must not mention a single row id of another one.
// The branches are closed at the end, so the other smoke scripts keep working with the main branch only.
//   node test/smoke/branches.smoke.mjs      (needs DATABASE_* like the scripts that use `sql`)
import { io } from 'socket.io-client';
import { API, createPatient, expect, expectOk, expectStatus, login, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ROOT = API.replace(/\/api\/v\d+\/?$/, '');
const PASSWORD = 'Smoke-Pass-2026!';
const ctx = { events: { a: [], b: [], head: [], boardA: [], boardB: [] }, sockets: [] };

const call = async (token, branch, method, path, body) => {
  const headers = { Authorization: `Bearer ${token}` };
  if (branch) headers['X-Branch-Id'] = branch;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // a file: only its bytes matter
  }
  return { status: res.status, text, body: json, data: json?.data, error: json?.error, meta: json?.meta };
};
const at = (token, branch) => ({
  get: (path) => call(token, branch, 'GET', path),
  post: (path, body = {}) => call(token, branch, 'POST', path, body),
  put: (path, body = {}) => call(token, branch, 'PUT', path, body),
  patch: (path, body = {}) => call(token, branch, 'PATCH', path, body),
  delete: (path) => call(token, branch, 'DELETE', path),
});

const connect = (auth, bucket) =>
  new Promise((resolve, reject) => {
    const socket = io(`${ROOT}/realtime`, { auth, transports: ['websocket'], reconnection: false });
    ctx.sockets.push(socket);
    socket.onAny((event, payload) => bucket.push({ event, payload }));
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });

const SCHEDULE = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, { start: '00:00', end: '23:59' }]));

/** A branch with a manager (every permission a branch can have), a doctor and one paid visit. */
const openBranch = async (name) => {
  const code = `SM-${uid().toUpperCase()}`;
  const region = ctx.regions.find((r) => r.nameUz.startsWith(name));
  const branch = expectOk(
    await ctx.admin.post('/branches', { code, name: `${name} ${code}`, regionId: region.id, districtId: region.units[0].id, address: `${name} manzili`, phone: '+998711234567' }),
    `open ${name}`,
  ).data;
  const manager = `mgr-${code.toLowerCase()}`;
  const person = (first) => ({ firstName: first, lastName: `Smoke${uid()}`, password: PASSWORD, branchId: branch.id });
  const user = expectOk(await ctx.admin.post('/users', { ...person('Menejer'), login: manager, role: 'STAFF' }), 'manager').data;
  expect(user.branchId === branch.id && user.branch.code === code, 'manager belongs to the branch', user.branch);
  await sql(
    `INSERT INTO user_permissions (user_id, permission)
     SELECT $1, permission FROM (SELECT DISTINCT permission FROM user_permissions UNION SELECT DISTINCT permission FROM role_permissions UNION SELECT unnest($2::text[])) p
     ON CONFLICT DO NOTHING`,
    [user.id, ctx.codes],
  );
  const doctor = expectOk(
    await ctx.admin.post('/users', {
      ...person('Shifokor'), login: `doc-${code.toLowerCase()}`, role: 'DOCTOR',
      doctor: { specialty: 'Terapevt', roomNumber: '101', workSchedule: SCHEDULE, serviceIds: [ctx.service.id] },
    }),
    'doctor',
  ).data;
  return { ...branch, managerLogin: manager, managerId: user.id, doctorId: doctor.doctor.id, doctorLogin: `doc-${code.toLowerCase()}`, api: at(await login(manager, PASSWORD)) };
};

const checkout = async (b) => {
  b.patient = await createPatient(b.api);
  const res = await b.api.post('/registrations', {
    idempotencyKey: crypto.randomUUID(), patientId: b.patient.id, items: [{ serviceId: ctx.service.id, doctorId: b.doctorId }], method: 'CASH', paidAmount: ctx.service.price,
  });
  const { payment, tickets } = expectStatus(res, 201, 'checkout').data;
  Object.assign(b, { payment, ticket: tickets[0], receipt: res.data.receipt });
};

/** One row in the modules a single visit does not touch. SQL rows name no branch: the database takes it from their parent. */
const fillModules = async (b) => {
  const inB = at(ctx.adminToken, b.id);
  expectOk(await inB.put(`/appointments/settings/${b.doctorId}`, { enabled: true, online: false, slotMinutes: 30, breakStart: null, breakEnd: null, horizonDays: 7 }), 'booking settings');
  const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const [slot] = expectOk(await b.api.get(`/appointments/slots?doctorId=${b.doctorId}&date=${day}`), 'slots').data.slots;
  b.appointment = expectOk(await b.api.post('/appointments', { doctorId: b.doctorId, startsAt: slot.startsAt, patientId: b.patient.id }), 'appointment').data;
  const equipment = expectOk(await b.api.post('/equipment', { name: `Muzlatgich ${uid()}` }), 'equipment').data;
  b.point = expectOk(await b.api.post('/temperature-log/points', { equipmentId: equipment.id, low: 2, high: 8, shifts: [{ name: 'Kun', until: '23:59' }], weekdays: [1, 2, 3, 4, 5, 6, 7] }), 'temperature point').data;
  ctx.program ??= expectOk(await ctx.admin.post('/hygiene-training/programs', { name: `Dastur ${uid()}` }), 'hygiene program').data;
  const group = { programId: ctx.program.id, organization: 'Smoke MChJ', trainerName: 'Karimov Aziz', startsOn: day, endsOn: day, participants: [{ fullName: 'Aliyev Vali' }] };
  b.group = expectOk(await b.api.post('/hygiene-training/groups', group), 'hygiene group').data;
  const own = async (text, params) => {
    const [row] = await sql(`${text} RETURNING branch_id`, params);
    expect(row.branch_id === b.id, 'the branch comes from the parent row', text);
  };
  await own(`INSERT INTO online_payment_orders (payment_id, order_no) VALUES ($1, $2)`, [b.payment.id, String(Date.now()).slice(-10)]);
  await own(
    `INSERT INTO online_payments (provider, external_id, payment_id, amount, provider_time, held_until, created_at) VALUES ('PAYME', $2, $1, 1, now(), now(), now())`,
    [b.payment.id, `smoke-${uid()}`],
  );
  await own(
    `INSERT INTO sms_messages (kind, dedupe_key, patient_id, status, send_after, expires_at) VALUES ('RESULT_READY', $2, $1, 'SENT', now(), now())`,
    [b.patient.id, `smoke-${uid()}`],
  );
};

/** Ids of all rows of a branch — none of them may appear in another branch's answers. */
const idsOf = async (branchId) => {
  const tables = await sql(
    `SELECT c.table_name AS t FROM information_schema.columns c
     JOIN information_schema.columns i ON i.table_schema = c.table_schema AND i.table_name = c.table_name AND i.column_name = 'id' AND i.data_type = 'uuid'
     WHERE c.table_schema = 'public' AND c.column_name = 'branch_id'`,
  );
  const ids = new Map();
  for (const { t } of tables) for (const { id } of await sql(`SELECT id FROM "${t}" WHERE branch_id = $1`, [branchId])) ids.set(id, t);
  return ids;
};

await runScenarios(
  'Branches',
  [
    ['every table is classified, and every branch table is protected', async () => {
      const source = await import('../../dist/database/reference/branch-tables.js');
      const branchTables = [...source.BRANCH_TABLES.map((t) => t.table), ...source.BRANCH_JOURNALS, 'users'];
      const known = new Set([...branchTables, ...source.NETWORK_TABLES]);
      const rows = await sql(
        `SELECT c.relname AS name, c.relrowsecurity AND c.relforcerowsecurity AS rls, EXISTS (SELECT 1 FROM pg_policies p WHERE p.tablename = c.relname AND p.policyname = 'branch_scope') AS policy
         FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'`,
      );
      expect(rows.every((r) => known.has(r.name)), 'add the table to BRANCH_TABLES or NETWORK_TABLES', rows.filter((r) => !known.has(r.name)));
      const open = rows.filter((r) => branchTables.includes(r.name) && !(r.rls && r.policy));
      expect(open.length === 0, 'row-level security is on', open);
    }],
    ['regions of Uzbekistan: 14 regions, 175 districts, 31 cities', async () => {
      const token = await login('admin01');
      ctx.adminToken = token;
      ctx.admin = at(token, 'all');
      ctx.regions = expectStatus(await ctx.admin.get('/geo/regions'), 200, 'regions').data;
      const units = ctx.regions.flatMap((r) => r.units);
      const count = (kind) => units.filter((u) => u.kind === kind).length;
      expect(ctx.regions.length === 14 && count('DISTRICT') === 175 && count('CITY') === 31, 'counts', [ctx.regions.length, count('DISTRICT'), count('CITY')]);
      const [first, second] = ctx.regions;
      const wrong = await ctx.admin.post('/branches', { code: `X-${uid().toUpperCase()}`, name: `X ${uid()}`, regionId: first.id, districtId: second.units[0].id });
      expectStatus(wrong, 400, 'a district of another region');
    }],
    ['open two branches with staff', async () => {
      const catalog = expectStatus(await ctx.admin.get('/kiosk/catalog'), 200, 'catalog').data;
      ctx.service = catalog.departments.flatMap((d) => d.services).find((s) => s.price > 0);
      ctx.codes = expectStatus(await ctx.admin.get('/permissions/catalog'), 200, 'codes').data.map((c) => c.code);
      ctx.main = expectStatus(await ctx.admin.get('/branches'), 200, 'branches').data.find((b) => b.isMain);
      ctx.a = await openBranch('Samarqand');
      ctx.b = await openBranch('Buxoro');
    }],
    ['connect sockets', async () => {
      await connect({ token: await login(ctx.a.managerLogin, PASSWORD) }, ctx.events.a);
      await connect({ token: await login(ctx.b.managerLogin, PASSWORD) }, ctx.events.b);
      await connect({ token: ctx.adminToken }, ctx.events.head);
      await connect({ branch: ctx.a.code }, ctx.events.boardA);
      await connect({ branch: ctx.b.code }, ctx.events.boardB);
      await new Promise((r) => setTimeout(r, 400));
    }],
    ['both branches work on their own: own ticket numbers, own receipt header', async () => {
      await checkout(ctx.b);
      await new Promise((r) => setTimeout(r, 400));
      for (const bucket of Object.values(ctx.events)) bucket.length = 0;
      await checkout(ctx.a);
      expect(ctx.a.ticket.ticketNumber === ctx.b.ticket.ticketNumber, 'numbering starts again in each branch', [ctx.a.ticket.ticketNumber, ctx.b.ticket.ticketNumber]);
      expect(ctx.a.payment.receiptNumber !== ctx.b.payment.receiptNumber, 'receipt numbers stay unique in the network');
      expect(ctx.a.receipt.hospitalName.includes(ctx.a.name) && ctx.a.receipt.hospitalAddress === 'Samarqand manzili', 'receipt header', ctx.a.receipt);
    }],
    ['live events reach the branch, its queue screen and the head office only', async () => {
      await new Promise((r) => setTimeout(r, 800));
      const names = (bucket) => ctx.events[bucket].map((e) => e.event);
      for (const bucket of ['a', 'head']) expect(names(bucket).includes('payment:updated') && names(bucket).includes('queue:updated'), `${bucket} hears the change`, names(bucket));
      expect(names('boardA').includes('queue:updated') && !names('boardA').includes('payment:updated'), 'board of A', names('boardA'));
      expect(names('b').length === 0 && names('boardB').length === 0, 'B hears nothing', [names('b'), names('boardB')]);
      expect(ctx.events.head.every((e) => e.payload.branchId === ctx.a.id), 'events name their branch', ctx.events.head);
      ctx.sockets.forEach((s) => s.close());
    }],
    ['appointments, laboratory journals, hygiene training, messages and online payments belong to a branch', async () => {
      for (const b of [ctx.a, ctx.b]) await fillModules(b);
      const list = async (api, path) => expectStatus(await api.get(path), 200, path).data.map((x) => x.id);
      expect((await list(ctx.a.api, '/appointments?limit=100')).join() === ctx.a.appointment.id, 'appointments of A');
      expect((await list(ctx.a.api, '/hygiene-training/groups?limit=100')).join() === ctx.a.group.id, 'groups of A');
      const all = await list(ctx.admin, '/appointments?limit=100');
      expect(all.includes(ctx.a.appointment.id) && all.includes(ctx.b.appointment.id), 'the head office sees both', all);
      expectStatus(await ctx.a.api.post(`/appointments/${ctx.b.appointment.id}/cancel`), 404, 'cancel in B');
      expectStatus(await ctx.a.api.get(`/temperature-log/points/${ctx.b.point.id}/month?month=2026-12`), 404, 'temperature of B');
      expect((await ctx.admin.get('/temperature-log')).error?.code === 'BRANCH_REQUIRED', 'one log at a time');
      const program = await ctx.a.api.post('/hygiene-training/programs', { name: `Dastur ${uid()}` });
      expect(program.status === 403 && program.error.code === 'HEAD_OFFICE_ONLY', 'programs are shared by all branches', program.body);
    }],
    ['no GET route of branch A shows a row of B or of the main branch', async () => {
      const foreign = new Map([...(await idsOf(ctx.b.id)), ...(await idsOf(ctx.main.id))]);
      // Names of the head office are public inside the network; B's own users are not
      const doc = await (await fetch(`${ROOT}/api/docs-json`)).json();
      const paths = Object.entries(doc.paths).filter(([, ops]) => ops.get).map(([p]) => p.replace(/^\/api\/v\d+/, ''));
      const scan = (res, path) => {
        for (const id of res.text.match(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/g) ?? []) {
          expect(!foreign.has(id), `GET ${path} shows ${foreign.get(id)} ${id} of another branch`);
        }
      };
      let lists = 0;
      for (const path of paths.filter((p) => !p.includes('{'))) {
        for (const api of [ctx.a.api, at(ctx.adminToken, ctx.a.id)]) {
          const res = await api.get(`${path}?limit=100&date=${new Date().toISOString().slice(0, 10)}`);
          const again = res.status === 400 ? await api.get(path) : res;
          expect(again.status < 500, `GET ${path}`, again.body);
          if (again.status === 200) lists += 1;
          scan(again, path);
        }
      }
      // One-record routes with ids of the other branches
      const samples = [];
      const perTable = new Map();
      for (const [id, t] of foreign) {
        if ((perTable.get(t) ?? 0) >= 2) continue;
        perTable.set(t, (perTable.get(t) ?? 0) + 1);
        samples.push(id);
      }
      let records = 0;
      for (const path of paths.filter((p) => (p.match(/\{/g) ?? []).length === 1)) {
        for (const id of samples) {
          const res = await ctx.a.api.get(path.replace(/\{\w+\}/, id));
          records += 1;
          expect(res.status < 500, `GET ${path} with ${foreign.get(id)}`, res.body);
          if (res.status !== 200) continue;
          // An empty list is fine; the row itself is not
          const empty = res.data == null || (Array.isArray(res.data) && res.data.length === 0) || !JSON.stringify(res.data).includes(id);
          expect(empty, `GET ${path} opened ${foreign.get(id)} ${id} of another branch`, res.data);
        }
      }
      console.log(`      ${lists} lists, ${records} record requests checked`);
      expect(lists > 60 && records > 500, 'the sweep really ran', [lists, records]);
    }],
    ['A cannot change or use anything of B', async () => {
      const { api } = ctx.a;
      expectStatus(await api.patch(`/patients/${ctx.b.patient.id}`, { lastName: 'Hacked' }), 404, 'edit patient');
      expectStatus(await api.delete(`/patients/${ctx.b.patient.id}`), 404, 'delete patient');
      expectStatus(await api.post(`/payments/${ctx.b.payment.id}/refund`, { amount: 1, reason: 'smoke' }), 404, 'refund');
      expectStatus(await api.post(`/queues/${ctx.b.ticket.id}/call`), 404, 'call ticket');
      expectStatus(await api.patch(`/users/${ctx.b.managerId}`, { lastName: 'Hacked' }), 404, 'edit employee');
      const body = { idempotencyKey: crypto.randomUUID(), method: 'CASH', paidAmount: 0 };
      const items = (doctorId) => [{ serviceId: ctx.service.id, doctorId }];
      for (const [label, extra] of [
        ['patient of B', { patientId: ctx.b.patient.id, items: items(ctx.a.doctorId) }],
        ['doctor of B', { patientId: ctx.a.patient.id, items: items(ctx.b.doctorId) }],
      ]) {
        const res = await api.post('/registrations', { ...body, ...extra });
        expect(res.status >= 400 && res.status < 500, `${label} refused`, res.body);
      }
    }],
    ['a branch employee cannot leave the branch or touch shared data', async () => {
      const token = await login(ctx.a.managerLogin, PASSWORD);
      for (const branch of [ctx.b.id, ctx.main.id, 'all']) {
        const res = await at(token, branch).get('/patients');
        expect(res.status === 403 && res.error.code === 'BRANCH_FORBIDDEN', `X-Branch-Id: ${branch}`, res.body);
      }
      const { api } = ctx.a;
      const price = await api.patch(`/services/${ctx.service.id}`, { price: 1 });
      expect(price.status === 403 && price.error.code === 'HEAD_OFFICE_ONLY', 'price of the whole network', price.body);
      expectStatus(await api.get('/reports/branches'), 403, 'comparison');
      expectStatus(await api.post('/branches', { code: 'HACK', name: 'Hack' }), 403, 'open a branch');
      const own = expectStatus(await api.get('/branches'), 200, 'own branch').data;
      expect(own.length === 1 && own[0].id === ctx.a.id, 'sees their own branch only', own);
      const staff = { firstName: 'X', lastName: 'Y', password: PASSWORD, role: 'STAFF' };
      expectStatus(await api.post('/users', { ...staff, login: `x-${uid()}`, branchId: ctx.b.id }), 403, 'staff for B');
      expectStatus(await api.post('/users', { ...staff, login: `x-${uid()}`, branchId: null }), 403, 'head office account');
      const mine = expectOk(await api.post('/users', { ...staff, login: `x-${uid()}` }), 'own employee').data;
      expect(mine.branchId === ctx.a.id, 'a new employee joins the branch', mine.branchId);
      const list = expectStatus(await api.get('/users?limit=100'), 200, 'staff').data;
      expect(list.length > 0 && list.every((u) => u.branchId === ctx.a.id), 'staff list', list.map((u) => u.login));
    }],
    ['the database itself refuses a mixed row', async () => {
      const mixed = await sql(`INSERT INTO visits (queue_ticket_id, patient_id, doctor_id, branch_id) VALUES ($1, $2, $3, $4)`, [ctx.a.ticket.id, ctx.b.patient.id, ctx.a.doctorId, ctx.a.id]).catch((e) => e);
      expect(mixed.code === 'BR002', 'another branch in one row', mixed.message ?? mixed);
      const moved = await sql('UPDATE patients SET branch_id = $2 WHERE id = $1', [ctx.a.patient.id, ctx.b.id]).catch((e) => e);
      expect(moved.code === 'BR003', 'moving a row', moved.message ?? moved);
    }],
    ['days are closed branch by branch', async () => {
      const date = (await sql(`SELECT to_char(now() AT TIME ZONE 'Asia/Tashkent', 'YYYY-MM-DD') AS d`))[0].d;
      const day = expectStatus(await ctx.a.api.get(`/day-close?date=${date}`), 200, 'day of A').data;
      expect(day.payments.length === 1 && day.payments[0].paymentId === ctx.a.payment.id, 'only the payment of A', day.payments.map((p) => p.receiptNumber));
      const items = day.payments.flatMap((p) => p.items.map((i) => ({ paymentId: p.paymentId, paymentItemId: i.paymentItemId, method: 'CASH', amount: i.amount })));
      expectOk(await ctx.a.api.post('/day-close', { date, items }), 'close A');
      const closed = await ctx.a.api.post(`/payments/${ctx.a.payment.id}/cancel`, { reason: 'smoke test' });
      expect(closed.status === 409 && closed.error.code === 'DAY_CLOSED', 'A is locked', closed.body);
      expect(expectStatus(await ctx.b.api.get(`/day-close?date=${date}`), 200, 'day of B').data.closure === null, 'B is still open');
      const inAll = expectStatus(await ctx.admin.get(`/payments/${ctx.b.payment.id}`), 200, 'payment of B').data;
      expect(inAll.dayClosed === false, 'the head office sees the state of the right branch');
    }],
    ['the head office sees all branches, but changes one it chose', async () => {
      const find = async (api, b) => expectStatus(await api.get(`/patients?search=${encodeURIComponent(b.patient.phone)}`), 200, 'search').data.length;
      expect((await find(ctx.admin, ctx.a)) === 1 && (await find(ctx.admin, ctx.b)) === 1, 'both patients under "all"');
      const inA = at(ctx.adminToken, ctx.a.id);
      expect((await find(inA, ctx.a)) === 1 && (await find(inA, ctx.b)) === 0, 'one patient in A');
      const noBranch = await ctx.admin.patch(`/patients/${ctx.a.patient.id}`, { profession: 'x' });
      expect(noBranch.status === 400 && noBranch.error.code === 'BRANCH_REQUIRED', 'a change needs a branch', noBranch.body);
      const region = ctx.regions[2];
      const edited = expectStatus(await inA.patch(`/patients/${ctx.a.patient.id}`, { regionId: region.id, districtId: region.units[1].id }), 200, 'edit in A').data;
      expect(edited.regionId === region.id && edited.districtId === region.units[1].id, 'address of the patient', edited);
      const stats = expectStatus(await ctx.admin.get('/reports/branches'), 200, 'comparison').data;
      const row = stats.find((s) => s.branchId === ctx.a.id);
      expect(row.revenue.total === ctx.service.price && row.newPatients === 1, 'numbers of A', row);
      expect(stats.length >= 3, 'every branch is listed', stats.length);
    }],
    ['queue screens: by branch code only', async () => {
      const board = (q) => fetch(`${API}/queues/board${q}`).then(async (r) => ({ status: r.status, ...(await r.json()) }));
      const a = await board(`?branch=${ctx.a.code}`);
      expect(a.status === 200 && a.data.waiting.length === 1 && a.data.settings.hospitalName.includes(ctx.a.name), 'board of A', a);
      expect((await board('')).error.code === 'BRANCH_REQUIRED', 'which branch?');
      expect((await board('?branch=NOPE')).status === 404, 'unknown branch');
    }],
    ['a doctor stays in the branch, other staff can move', async () => {
      const users = expectStatus(await ctx.admin.get('/users?limit=100&search=Smoke'), 200, 'users').data;
      const doctor = users.find((u) => u.login === ctx.a.doctorLogin);
      const res = await ctx.admin.patch(`/users/${doctor.id}`, { branchId: ctx.b.id });
      expect(res.status === 409 && res.error.code === 'DOCTOR_BRANCH_FIXED', 'doctor', res.body);
      const moved = expectStatus(await ctx.admin.patch(`/users/${ctx.b.managerId}`, { branchId: ctx.a.id }), 200, 'move').data;
      expect(moved.branchId === ctx.a.id, 'moved', moved.branchId);
      expect((await ctx.b.api.get(`/patients/${ctx.b.patient.id}`)).status === 404, 'the old branch is gone at once');
      expectStatus(await ctx.b.api.get(`/patients/${ctx.a.patient.id}`), 200, 'the new one is open');
    }],
    ['a closed branch: its staff is out, its data stays', async () => {
      for (const b of [ctx.a, ctx.b]) expectStatus(await ctx.admin.patch(`/branches/${b.id}`, { isActive: false }), 200, 'close');
      const out = await ctx.a.api.get('/patients');
      expect(out.status === 403 && out.error.code === 'BRANCH_INACTIVE', 'staff of a closed branch', out.body);
      expectStatus(await (await superAdmin()).patch(`/branches/${ctx.main.id}`, { isActive: false }), 400, 'the main branch stays open');
      expect((await sql('SELECT count(*)::int AS n FROM payments WHERE branch_id = $1', [ctx.a.id]))[0].n === 1, 'data stays');
    }],
  ],
  ctx,
);
ctx.sockets.forEach((s) => s.close());
