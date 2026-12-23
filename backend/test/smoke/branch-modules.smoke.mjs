// Patients and payment providers do not know about branches: the Telegram bot asks for one, and a payment is found by its
// order number. Checks that the booking and the money end up in the right branch.
//   npm run build && node test/smoke/branch-modules.smoke.mjs
// Needs the .env variables, a running API with the demo seed and the test keys of online-payments.smoke.mjs.
import { createRequire } from 'node:module';
import { API, createPatient, expect, expectOk, expectStatus, login, runScenarios, sql, uid } from './lib.mjs';

const require = createRequire(import.meta.url);
const { NestFactory } = require('@nestjs/core');
const { Bot } = require('grammy');
const { AppModule } = require('../../dist/app.module');
const { runAsSystem } = require('../../dist/common/branch-scope/branch-scope');
const { TelegramBotService } = require('../../dist/modules/telegram-bot/telegram-bot.service');
const { BookingNotices } = require('../../dist/modules/telegram-bot/booking-notices');

process.env.TELEGRAM_BOT_TOKEN = '';
const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
const calls = [];
const bot = new Bot('1:x', { botInfo: { id: 1, is_bot: true, first_name: 'b', username: 'b', can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false } });
bot.api.config.use(async (_prev, method, payload) => {
  calls.push({ method, ...payload });
  return { ok: true, result: { message_id: calls.length, date: 0, chat: { id: 1, type: 'private' } } };
});
bot.use((_ctx, next) => runAsSystem(next));
app.get(TelegramBotService)['conversation'].register(bot);

const user = Math.floor(Math.random() * 1e9) + 1e9;
const from = { id: user, is_bot: false, first_name: 'T' };
const chat = { id: user, type: 'private', first_name: 'T' };
let update = 0;
async function send(part) {
  const start = calls.length;
  await bot.handleUpdate({ update_id: ++update, ...part });
  return calls.slice(start).filter((c) => c.method === 'sendMessage' || c.method === 'editMessageText');
}
const message = { message_id: 1, date: 0, from, chat };
const say = (text) => send({ message: { ...message, text } });
const share = (phone) => send({ message: { ...message, contact: { phone_number: phone, first_name: 'T', user_id: user } } });
const tap = (data) => send({ callback_query: { id: '1', from, chat_instance: '1', data, message: { ...message, text: 'x' } } });
const buttons = (m) => (m?.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data);
const find = (m, prefix) => buttons(m).find((d) => d.startsWith(prefix));

const PASSWORD = 'Smoke-Pass-2026!';
const phone = `+99893${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
const ctx = {};

/** API client of the super admin inside one branch. */
const inBranch = (branchId) => {
  const call = async (method, path, body) => {
    const headers = { Authorization: `Bearer ${ctx.token}`, 'X-Branch-Id': branchId, 'Content-Type': 'application/json' };
    const res = await fetch(`${API}${path}`, { method, headers, body: body && JSON.stringify(body) });
    const json = await res.json().catch(() => null);
    return { status: res.status, body: json, data: json?.data, error: json?.error };
  };
  return { get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b), put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b) };
};

const openBranch = async (name) => {
  const code = `BM-${uid().toUpperCase()}`;
  const branch = expectOk(await ctx.all.post('/branches', { code, name: `${name} ${code}`, address: `${name} manzili`, phone: '+998712223344' }), 'open').data;
  const api = inBranch(branch.id);
  const week = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, { start: '08:00', end: '20:00' }]));
  const doctor = expectOk(
    await api.post('/users', {
      firstName: 'Shifokor', lastName: `Smoke${uid()}`, login: `bm-${code.toLowerCase()}`, password: PASSWORD, role: 'DOCTOR', branchId: branch.id,
      doctor: { specialty: 'Terapevt', roomNumber: '7', workSchedule: week, serviceIds: [ctx.service.id] },
    }),
    'doctor',
  ).data.doctor;
  expectOk(await api.put(`/appointments/settings/${doctor.id}`, { enabled: true, online: true, slotMinutes: 30, breakStart: null, breakEnd: null, horizonDays: 7 }), 'online booking');
  const patient = await createPatient(api);
  await sql('UPDATE patients SET phone = $2 WHERE id = $1', [patient.id, phone]);
  return { ...branch, api, doctorId: doctor.id, patient };
};

const payme = async (method, params) => {
  const key = process.env.PAYME_TEST_KEY ?? 'payme-test';
  const headers = { 'Content-Type': 'text/json; charset=UTF-8', Authorization: `Basic ${Buffer.from(`Paycom:${key}`).toString('base64')}` };
  return (await fetch(`${API}/pay/payme`, { method: 'POST', headers, body: JSON.stringify({ id: 1, method, params }) })).json();
};

await runScenarios('Branches: bot and online payments', [
  ['two branches with online booking', async () => {
    ctx.token = await login('admin01');
    ctx.all = inBranch('all');
    ctx.service = expectStatus(await ctx.all.get('/kiosk/catalog'), 200, 'catalog').data.departments.flatMap((d) => d.services).find((s) => s.price > 0);
    await sql('UPDATE doctor_booking_settings SET online = false');
    ctx.a = await openBranch('Samarqand');
    ctx.b = await openBranch('Buxoro');
  }],
  ['the bot asks for the branch and then shows only its doctors and patients', async () => {
    await tap('lang:uz');
    await share(phone);
    const [branches] = await say('📅 Qabulga yozilish');
    expect(buttons(branches).sort().join() === [ctx.a, ctx.b].map((b) => `bk:br:${b.id}`).sort().join(), 'both branches', branches);
    const [doctors] = await tap(`bk:br:${ctx.b.id}`);
    expect(buttons(doctors).join() === `bk:doc:${ctx.b.doctorId},bk:brs`, 'doctors of B', doctors);
    expect(buttons((await tap('bk:brs'))[0]).length === 2, 'back to the branches');
    await tap(`bk:br:${ctx.b.id}`);
    expect((await tap(`bk:doc:${ctx.a.doctorId}`))[0].text.includes('eskirgan'), 'a doctor of another branch is refused');
    const [days] = await tap(`bk:doc:${ctx.b.doctorId}`);
    const [times] = await tap(buttons(days).filter((d) => d.startsWith('bk:day:'))[1]);
    const [who] = await tap(find(times, 'bk:time:'));
    expect(find(who, `bk:who:${ctx.b.patient.id}`) && !find(who, `bk:who:${ctx.a.patient.id}`), 'patients of B', who);
    const [confirm] = await tap(`bk:who:${ctx.b.patient.id}`);
    expect(confirm.text.includes('Buxoro manzili'), 'the address is shown', confirm);
    expect((await tap('bk:ok'))[0].text.includes('yozildingiz'), 'booked');
    const rows = await sql('SELECT id, branch_id, patient_id FROM appointments WHERE contact_phone = $1', [phone]);
    expect(rows.length === 1 && rows[0].branch_id === ctx.b.id && rows[0].patient_id === ctx.b.patient.id, 'stored in B', rows);
    ctx.booking = rows[0].id;
  }],
  ['a notice carries the phone of the branch; the patient’s answer is logged there', async () => {
    const start = calls.length;
    await runAsSystem(() => app.get(BookingNotices).changed(bot, { id: ctx.booking, kind: 'MOVED' }));
    expect(calls[start]?.text.includes('Buxoro manzili'), 'moved notice', calls[start]);
    expect((await tap(`ap:cancel:${ctx.booking}`))[0].text.includes('bekor qilindi'), 'cancelled');
    const log = await sql(`SELECT DISTINCT branch_id FROM audit_logs WHERE entity_id = $1`, [ctx.booking]);
    expect(log.length === 1 && log[0].branch_id === ctx.b.id, 'audit log of B', log);
  }],
  ['a Payme payment finds its branch by the order number', async () => {
    const { api, patient, doctorId, id } = ctx.b;
    const body = { idempotencyKey: crypto.randomUUID(), patientId: patient.id, items: [{ serviceId: ctx.service.id, doctorId }], method: 'CASH', paidAmount: 0 };
    const { payment } = expectStatus(await api.post('/registrations', body), 201, 'checkout').data;
    const links = expectStatus(await api.post(`/payments/${payment.id}/online/links`), 200, 'links').data;
    const order = /ac\.order_id=(\d+)/.exec(Buffer.from(links.find((l) => l.provider === 'PAYME').url.split('/').pop(), 'base64').toString())[1];
    const trans = crypto.randomUUID().replaceAll('-', '').slice(0, 24);
    const params = { id: trans, time: Date.now(), amount: payment.totalAmount * 100, account: { order_id: order } };
    expect((await payme('CreateTransaction', params)).result?.state === 1, 'created');
    expect((await payme('PerformTransaction', { id: trans })).result?.state === 2, 'performed');
    expect(expectStatus(await api.get(`/payments/${payment.id}`), 200, 'payment').data.status === 'PAID', 'paid');
    const rows = await sql(
      `SELECT branch_id FROM online_payments WHERE payment_id = $1 UNION ALL SELECT branch_id FROM payment_transactions WHERE payment_id = $1
       UNION ALL SELECT branch_id FROM audit_logs WHERE entity = 'OnlinePayment' AND created_at > now() - interval '1 minute' AND new_value::text LIKE '%' || $2 || '%'`,
      [payment.id, trans],
    );
    expect(rows.length >= 2 && rows.every((r) => r.branch_id === id), 'every row in B', rows);
    const statement = (await payme('GetStatement', { from: params.time - 60_000, to: params.time + 60_000 })).result.transactions;
    expect(statement.some((t) => t.id === trans), 'one statement for the whole network', statement);
  }],
]);
for (const b of [ctx.a, ctx.b].filter(Boolean)) await ctx.all.patch(`/branches/${b.id}`, { isActive: false });
await app.close();
