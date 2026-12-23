// SMS queue against a fake Eskiz on this machine: nothing leaves it. Messages go out only by day, so the clinic is
// moved to a time zone where it is noon and moved back at the end.
// Start the backend with: ESKIZ_URL=http://127.0.0.1:4999 ESKIZ_EMAIL=a@b.c ESKIZ_PASSWORD=x SMS_TEST_MODE=false SMS_DELAY_SECONDS=1
import { createServer } from 'node:http';
import { formData, MIME, pdfFile } from './fixtures.mjs';
import { createPatient, expect, expectOk, expectStatus, pickServices, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const PORT = 4999;
const ctx = {};
const gateway = { sent: [], logins: 0, token: '', replies: [], state: 'WAITING' };

const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const form = chunks.length ? await new Response(Buffer.concat(chunks), { headers: { 'content-type': req.headers['content-type'] } }).formData() : new FormData();
  const answer = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  if (req.url === '/api/auth/login') {
    gateway.token = `t${(gateway.logins += 1)}`;
    return answer(200, { message: 'token_generated', data: { token: gateway.token }, token_type: 'bearer' });
  }
  if (req.headers.authorization !== `Bearer ${gateway.token}`) return answer(401, { message: 'Expired' });
  if (req.url.startsWith('/api/message/sms/status_by_id/')) return answer(200, { status: 'success', data: { status: gateway.state } });
  const forced = gateway.replies.shift();
  if (forced) return answer(forced, { message: `forced ${forced}` });
  gateway.sent.push(Object.fromEntries(form));
  return answer(200, { id: `m-${uid()}-${gateway.sent.length}`, message: 'Waiting for SMS provider', status: 'waiting' });
});

/** A zone where it is noon now ("Etc/GMT-5" is UTC+5). */
const noonZone = () => {
  const offset = 12 - new Date().getUTCHours();
  return offset ? `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}` : 'UTC';
};

const until = async (check, label, ms = 12_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) if (await check()) return;
  throw new Error(`Timed out: ${label}`);
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const phoneOf = (p) => p.phone.replace(/\D/g, '');
const sentTo = (p) => gateway.sent.filter((m) => m.mobile_phone === phoneOf(p));
const rows = (p) => sql('SELECT status, error, attempts, text FROM sms_messages WHERE patient_id = $1 ORDER BY created_at', [p.id]);

/** A visit with a stored result. */
async function result(patient, paid = true) {
  const { service, doctor } = ctx.pick;
  const visit = expectStatus(
    await ctx.reg.post('/registrations', { idempotencyKey: crypto.randomUUID(), patientId: patient.id, items: [{ serviceId: service.id, doctorId: doctor.id }], method: 'CASH', paidAmount: paid ? service.price : 0 }),
    201,
    'checkout',
  ).data;
  const file = { name: 'natija.pdf', type: MIME.pdf, data: pdfFile('Smoke') };
  const res = expectStatus(await ctx.sa.upload('/lab-results', formData({ patientId: patient.id, queueTicketId: visit.tickets[0].id, title: 'OIV tahlili' }, { file })), 201, 'upload').data;
  return { id: res.id, paymentId: visit.payment.id, price: service.price };
}

const scenarios = [
  ['SMS is on', async () => {
    await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
    ctx.sa = await superAdmin();
    ctx.reg = await registrar();
    [ctx.pick] = await pickServices(ctx.reg, 1);
    await sql("UPDATE sms_messages SET status = 'CANCELLED' WHERE status IN ('QUEUED', 'SENT')");
    expect(expectOk(await ctx.sa.get('/sms/status'), 'status').data.state === 'ON', 'state');
    expectStatus(await ctx.reg.get('/sms/status'), 403, 'super admin only');
  }],

  ['two results at once: one message, without the test name', async () => {
    const p = (ctx.p = await createPatient(ctx.reg));
    await Promise.all([result(p), result(p)]);
    await until(() => sentTo(p).length, 'message');
    await pause(2500);
    const [m, ...more] = sentTo(p);
    expect(!more.length, 'one message', sentTo(p));
    expect(m.from === '4546' && /tayyor/.test(m.message) && !/OIV|tahlil/i.test(m.message) && !m.message.includes(p.lastName), 'no medical or personal data', m);
    expect(/^[\x20-\x7e]+$/.test(m.message), 'plain alphabet', m.message);
    expect((await rows(p)).map((r) => r.status).sort().join() === 'CANCELLED,SENT', 'queue', await rows(p));
  }],

  ['the delivery state is read back and shown with the result', async () => {
    gateway.state = 'DELIVERED';
    await until(async () => (await rows(ctx.p)).some((r) => r.status === 'DELIVERED'), 'delivered');
    const { items } = expectOk(await ctx.sa.get(`/lab-results?patientId=${ctx.p.id}`), 'results').data;
    expect(items.filter((i) => i.sms === 'DELIVERED').length === 1, 'view', items.map((i) => i.sms));
  }],

  ['an unpaid result waits for the payment', async () => {
    const p = await createPatient(ctx.reg);
    const r = await result(p, false);
    await pause(2500);
    expect(!(await rows(p)).length, 'nothing queued');
    expectOk(await ctx.reg.post(`/payments/${r.paymentId}/pay`, { amount: r.price, method: 'CASH' }), 'pay');
    await until(() => sentTo(p).length === 1, 'message after the payment');
  }],

  ['an expired token is renewed; a busy gateway is tried again, a refusal is not', async () => {
    const [a, b, c] = [await createPatient(ctx.reg), await createPatient(ctx.reg), await createPatient(ctx.reg)];
    const { logins } = gateway;
    gateway.token = 'changed';
    await result(a);
    await until(() => sentTo(a).length === 1, 'sent after a new login');
    expect(gateway.logins === logins + 1, 'one login', gateway.logins);
    gateway.replies = [503];
    await result(b);
    await until(async () => (await rows(b))[0]?.attempts === 1 && (await rows(b))[0].status === 'QUEUED', 'queued again');
    await sql('UPDATE sms_messages SET send_after = now() WHERE patient_id = $1', [b.id]);
    await until(() => sentTo(b).length === 1, 'second attempt');
    gateway.replies = [400];
    await result(c);
    await until(async () => (await rows(c))[0]?.status === 'FAILED', 'failed');
    await pause(2500);
    expect(!sentTo(c).length, 'not repeated');
    expect(expectOk(await ctx.sa.get('/sms/status'), 'status').data.lastError.error.includes('forced 400'), 'last error');
  }],

  ['a result deleted before sending gets no message', async () => {
    const p = await createPatient(ctx.reg);
    const r = await result(p);
    expectOk(await ctx.sa.delete(`/lab-results/${r.id}`), 'delete');
    await until(async () => (await rows(p))[0]?.status === 'CANCELLED', 'cancelled');
    expect(!sentTo(p).length, 'nothing sent');
  }],

  ['appointments: one reminder a day before, none for a cancelled, just made or already reminded booking', async () => {
    const add = async (phone, status, created) =>
      (await sql(
        `INSERT INTO appointments (doctor_id, contact_name, contact_phone, starts_at, ends_at, status, created_at)
         VALUES ($1, 'Smoke', $2, date_trunc('minute', now()) + $5::interval, date_trunc('minute', now()) + $5::interval + interval '1 minute', $3, now() - $4::interval) RETURNING id`,
        [ctx.pick.doctor.id, phone, status, created, `${1200 + Math.floor(Math.random() * 180)} minutes`],
      ))[0].id;
    const number = () => `+99890${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
    const [due, fresh, cancelled, told] = [number(), number(), number(), number()];
    const ids = [await add(due, 'BOOKED', '3 days'), await add(fresh, 'BOOKED', '1 minute'), await add(cancelled, 'CANCELLED', '3 days')];
    // Booked just now until the Telegram reminder is stored, so the queue cannot take it in between
    ids.push(await add(told, 'BOOKED', '1 minute'));
    await sql("INSERT INTO appointment_reminders (appointment_id, kind, starts_at, sent_at) SELECT id, 'DAY', starts_at, now() FROM appointments WHERE id = $1", [ids[3]]);
    await sql("UPDATE appointments SET created_at = now() - interval '3 days' WHERE id = $1", [ids[3]]);
    try {
      const to = (n) => gateway.sent.filter((m) => m.mobile_phone === n.replace('+', ''));
      await until(() => to(due).length, 'reminder');
      await pause(3000);
      expect(to(due).length === 1 && /\d\d\.\d\d\.\d{4} kuni soat \d\d:\d\d/.test(to(due)[0].message), 'one reminder with the time', to(due));
      expect(!to(fresh).length && !to(cancelled).length && !to(told).length, 'no other reminders');
    } finally {
      await sql('DELETE FROM appointments WHERE id = ANY($1::uuid[])', [ids]);
    }
  }],

  ['switched off in the settings', async () => {
    const p = await createPatient(ctx.reg);
    expectOk(await ctx.sa.patch('/settings', { smsResultReady: false }), 'off');
    try {
      await result(p);
      await pause(2500);
      expect(!(await rows(p)).length, 'nothing queued');
    } finally {
      expectOk(await ctx.sa.patch('/settings', { smsResultReady: true }), 'on');
    }
  }],
];

const admin = await superAdmin();
const { timezone } = expectOk(await admin.get('/settings'), 'settings').data;
try {
  expectOk(await admin.patch('/settings', { timezone: noonZone() }), 'daytime');
  await runScenarios('SMS', scenarios, ctx);
} finally {
  await admin.patch('/settings', { timezone });
  server.close();
  server.closeAllConnections();
}
