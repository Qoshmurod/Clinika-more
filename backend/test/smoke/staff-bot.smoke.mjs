// The staff bot against the real database, with Telegram's API replaced by a recorder.
//   npm run build && node test/smoke/staff-bot.smoke.mjs     (needs the .env variables and a running API with the demo seed)
import { createRequire } from 'node:module';
import { createPatient, expect, expectOk, expectStatus, asUser, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const require = createRequire(import.meta.url);
const { NestFactory } = require('@nestjs/core');
const { Bot } = require('grammy');
const { AppModule } = require('../../dist/app.module');
const { runAsSystem } = require('../../dist/common/branch-scope/branch-scope');
const { LabCriticalEvents } = require('../../dist/modules/lab-registers/lab-critical.events');
const { LabCriticalService } = require('../../dist/modules/lab-registers/lab-critical.service');
const { StaffBotService } = require('../../dist/modules/staff-bot/staff-bot.service');
const { StaffLinkService } = require('../../dist/modules/staff-bot/staff-link.service');
const { TelegramBotService } = require('../../dist/modules/patient-bot/telegram-bot.service');

process.env.TELEGRAM_BOT_TOKEN = '';
process.env.STAFF_BOT_TOKEN = '';
const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
const service = app.get(StaffBotService);
const links = app.get(StaffLinkService);

const calls = [];
const newBot = () => {
  const bot = new Bot('1:x', { botInfo: { id: 1, is_bot: true, first_name: 'b', username: 'b', can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false } });
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, ...payload });
    return { ok: true, result: { message_id: calls.length, date: 0, chat: { id: 1, type: 'private' } } };
  });
  return bot;
};
const staff = newBot();
service.register(staff);
const patients = newBot();
patients.use((_ctx, next) => runAsSystem(next));
app.get(TelegramBotService)['conversation'].register(patients);

let update = 0;
async function send(bot, id, part) {
  const from = calls.length;
  await bot.handleUpdate({ update_id: ++update, ...part({ id, is_bot: false, first_name: 'T', username: `u${id}` }, { id, type: 'private', first_name: 'T' }) });
  return calls.slice(from).filter((c) => c.method === 'sendMessage' || c.method === 'editMessageText');
}
const command = (text) => (text.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] } : {});
const say = (id, text, bot = staff) => send(bot, id, (from, chat) => ({ message: { message_id: 1, date: 0, from, chat, text, ...command(text) } }));
const share = (id, phone) => send(patients, id, (from, chat) => ({ message: { message_id: 1, date: 0, from, chat, contact: { phone_number: phone, first_name: 'T', user_id: id } } }));
const tap = (id, data, bot = staff) => send(bot, id, (from, chat) => ({ callback_query: { id: '1', from, chat_instance: '1', data, message: { message_id: 1, date: 0, chat, text: 'x' } } }));
const menu = (m) => (m.at(-1).reply_markup?.keyboard ?? []).flat().map((b) => b.text ?? b);

const chatId = () => Math.floor(Math.random() * 1e9) + 1e9;
const ctx = { doctor: chatId(), head: chatId(), lab: chatId(), patient: chatId() };
const idOf = async (login) => (await sql('SELECT id FROM users WHERE login = $1', [login]))[0].id;
const connect = async (login, chat) => say(chat, `/start ${(await links.issueCode(await idOf(login))).code}`);

await runScenarios('staff bot', [
  ['a stranger gets nothing; a link works once and only while fresh', async () => {
    ctx.sa = await superAdmin();
    ctx.reg = await registrar();
    expectStatus(await ctx.reg.post('/staff-bot/link'), 409, 'no link while the bot is off');
    for (const text of ['/start', '📊 Bugungi hisobot', '🎫 Navbatim', 'salom']) expect((await say(ctx.doctor, text))[0].text.includes('faqat xodimlar'), text);
    expect((await tap(ctx.doctor, 'show:report'))[0].text.includes('faqat xodimlar'), 'button of a stranger');
    expect((await say(ctx.doctor, '/start wrong'))[0].text.includes('eskirgan'), 'wrong code');
    const { code } = await links.issueCode(await idOf('doctor01'));
    await sql("UPDATE staff_telegram_codes SET expires_at = now() - interval '1 second'");
    expect((await say(ctx.doctor, `/start ${code}`))[0].text.includes('eskirgan'), 'expired');
    const fresh = (await links.issueCode(await idOf('doctor01'))).code;
    const linked = await say(ctx.doctor, `/start ${fresh}`);
    expect(linked[0].text.startsWith('✅') && menu(linked).includes('🎫 Navbatim') && !menu(linked).includes('📊 Bugungi hisobot'), 'doctor’s menu', linked);
    expect((await say(ctx.head, `/start ${fresh}`))[0].text.includes('eskirgan'), 'used');
    const view = expectOk(await (await asUser('doctor01')).get('/staff-bot'), 'view').data;
    expect(view.enabled === false && view.link.username === `u${ctx.doctor}`, 'shown in the profile', view);
  }],

  ['the doctor sees numbers of the own queue in turn, never a name', async () => {
    const [doctor] = await sql("SELECT d.id, ds.service_id, s.price::float AS price FROM doctors d JOIN users u ON u.id = d.user_id JOIN doctor_services ds ON ds.doctor_id = d.id JOIN services s ON s.id = ds.service_id AND s.is_active WHERE u.login = 'doctor01' LIMIT 1");
    // The message lists only the first numbers: clear what other tests left waiting for this doctor
    await sql("UPDATE queue_tickets SET status = 'CANCELLED' WHERE doctor_id = $1 AND status IN ('WAITING', 'CALLED')", [doctor.id]);
    ctx.tickets = [];
    ctx.phone = `+99893${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
    for (let i = 0; i < 2; i += 1) {
      const patient = await createPatient(ctx.reg);
      if (i === 1) await sql('UPDATE patients SET phone = $2 WHERE id = $1', [patient.id, ctx.phone]);
      const done = expectOk(await ctx.reg.post('/registrations', { idempotencyKey: crypto.randomUUID(), patientId: patient.id, items: [{ serviceId: doctor.service_id, doctorId: doctor.id }], method: 'CASH', paidAmount: doctor.price }), 'checkout').data;
      ctx.tickets.push({ ...done.tickets[0], patient });
    }
    const [page] = await say(ctx.doctor, '🎫 Navbatim');
    const [a, b] = ctx.tickets;
    expect(page.text.indexOf(a.ticketNumber) > 0 && page.text.indexOf(a.ticketNumber) < page.text.indexOf(b.ticketNumber), 'in turn', page);
    expect(!page.text.includes(a.patient.lastName) && !page.text.includes(a.patient.patientCode), 'no patient data', page);
    expect((await say(ctx.doctor, '📅 Yozilganlar'))[0].text.startsWith('📅'), 'bookings');
    for (const text of ['📊 Bugungi hisobot', '📦 Kam qolgan reagentlar']) expect((await say(ctx.doctor, text))[0].text.includes('ruxsatingiz yo‘q'), `${text} refused`);
    expect((await tap(ctx.doctor, 'show:report'))[0].text.includes('ruxsatingiz yo‘q'), 'also by a button');
  }],

  ['the patient sees the place in the queue and is told about the call', async () => {
    const [, b] = ctx.tickets;
    await tap(ctx.patient, 'lang:uz', patients);
    expect((await say(ctx.patient, '🎫 Navbatim', patients))[0].text.includes('Raqamni yuborish'), 'number first');
    await share(ctx.patient, ctx.phone);
    const [place] = await say(ctx.patient, '🎫 Navbatim', patients);
    expect(place.text.includes(b.ticketNumber) && /Sizdan oldin \d+ kishi/.test(place.text), 'place', place);
    const ahead = Number(/oldin (\d+)/.exec(place.text)[1]);
    const [row] = await sql("SELECT count(*)::int AS n FROM queue_tickets t JOIN queue_tickets own ON own.id = $1 WHERE t.doctor_id = own.doctor_id AND t.queue_date = own.queue_date AND t.status = 'WAITING' AND t.id <> own.id", [b.id]);
    expect(ahead === row.n, 'people before', { ahead, row });
    expect((await say(ctx.patient, '🏥 Manzil va telefon', patients))[0].text.includes('🏥'), 'branches');
    expectOk(await (await asUser('doctor01')).post(`/queues/${b.id}/call`), 'call');
    expect((await say(ctx.patient, '🎫 Navbatim', patients))[0].text.includes('chaqirishdi'), 'called');
    const patientBot = app.get(TelegramBotService);
    patientBot['polling'].bot = patients;
    await runAsSystem(() => patientBot['notifyCalled']({ patientId: b.patient.id, ticketNumber: b.ticketNumber, roomNumber: '7' }));
    patientBot['polling'].bot = null;
    const told = calls.at(-1);
    expect(told.chat_id === ctx.patient && told.text.includes(b.ticketNumber) && told.text.includes('7-xona') && !told.text.includes(b.patient.lastName), 'told', told);
  }],

  ['management sees the same figures as the dashboard, the laboratory its waiting list', async () => {
    const linked = await connect('admin01', ctx.head);
    expect(['📊 Bugungi hisobot', '🧪 Laboratoriya', '📦 Kam qolgan reagentlar'].every((b) => menu(linked).includes(b)), 'head office menu', menu(linked));
    const { today } = expectOk(await ctx.sa.get('/reports/dashboard'), 'dashboard').data;
    const [page] = await say(ctx.head, '📊 Bugungi hisobot');
    const money = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(today.revenue.total).replace(/\s/g, ' ');
    expect(page.text.replace(/\s/g, ' ').includes(`Tushum: ${money} `) && page.text.includes(`Bemorlar: ${today.patients} `), 'figures', { page, today });
    const { count } = expectOk(await ctx.sa.get('/lab-critical-alerts/open-count'), 'count').data;
    expect((await say(ctx.head, '🧪 Laboratoriya'))[0].text.includes(`natijalar: ${count}`), 'critical');
    expect((await say(ctx.head, '📦 Kam qolgan reagentlar'))[0].text.startsWith('📦'), 'stock');
    await tap(ctx.head, 'lang:ru');
    expect((await say(ctx.head, '📊 Отчёт за сегодня'))[0].text.includes('Поступления'), 'russian');
    await tap(ctx.head, 'lang:uz');
  }],

  ['a critical result reaches those who acknowledge it, without name or value', async () => {
    const tag = uid();
    const test = expectStatus(await ctx.sa.post('/lab-tests', { code: `SB${tag}`, name: `SB ${tag}`, unit: 'u', ranges: [{ low: 3, high: 5, criticalLow: 2, criticalHigh: 6 }] }), 201, 'test').data;
    const mgr = await asUser('manager01');
    const { patient } = ctx.tickets[0];
    const report = expectStatus(await mgr.post('/lab-reports', { patientId: patient.id, title: `SB ${tag}`, testIds: [test.id] }), 201, 'report').data;
    expectOk(await mgr.put(`/lab-reports/${report.id}`, { values: [{ testId: test.id, value: '99.5' }] }), 'value');
    const [alert] = await sql('SELECT id FROM lab_critical_alerts WHERE lab_report_id = $1', [report.id]);
    const heard = new Promise((resolve) => app.get(LabCriticalEvents).onRaised(async (e) => resolve(e)));
    await runAsSystem(async () => app.get(LabCriticalService).announce({ alertId: alert.id, raised: true }));
    const event = await heard;
    const from = calls.length;
    await service.tellCritical(staff, event);
    const sent = calls.slice(from);
    expect(sent.some((c) => c.chat_id === ctx.head) && !sent.some((c) => c.chat_id === ctx.doctor), 'only the responsible', sent);
    expect(sent[0].text.includes(patient.patientCode) && !JSON.stringify(sent).includes(patient.lastName) && !JSON.stringify(sent).includes('99.5') && !JSON.stringify(sent).includes(tag), 'nothing medical', sent);
    expectOk(await mgr.delete(`/lab-reports/${report.id}`), 'clean up');
  }],

  ['the evening report: after closing, once a day, only when switched on', async () => {
    const reports = () => calls.filter((c) => c.text?.startsWith('🌙'));
    const { workingHours } = expectOk(await ctx.sa.get('/settings'), 'settings').data;
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date());
    const at = (time) => new Date(`${day}T${time}:00+05:00`);
    await service.eveningReports(staff, new Date(at(workingHours.end).getTime() - 60_000));
    expect(!reports().length, 'not before closing');
    await service.eveningReports(staff, at(workingHours.end));
    await service.eveningReports(staff, at(workingHours.end));
    expect(reports().length === 1 && reports()[0].chat_id === ctx.head, 'one report, not to the doctor', reports());
    await sql('UPDATE staff_telegram_links SET last_report_on = NULL');
    expect((await say(ctx.head, '🔔 Xabarnomalar'))[0].text.includes('o‘chirildi'), 'off');
    await service.eveningReports(staff, at(workingHours.end));
    expect(reports().length === 1, 'silent');
  }],

  ['a closed session closes the bot: reset password, blocked account, own disconnect', async () => {
    const login = `bot${uid()}`;
    const role = (await sql("SELECT role_id FROM users WHERE login = 'registrar01'"))[0].role_id;
    const branch = (await sql("SELECT branch_id FROM users WHERE login = 'registrar01'"))[0].branch_id;
    const user = expectStatus(await ctx.sa.post('/users', { login, password: 'Smoke-Pass-2026!', role: 'STAFF', roleId: role, branchId: branch, firstName: 'Bot', lastName: 'Sinov' }), 201, 'user').data;
    await sql('UPDATE users SET must_change_password = false WHERE id = $1', [user.id]);
    const chat = chatId();
    expect((await connect(login, chat))[0].text.startsWith('✅'), 'connected');
    await sql('UPDATE users SET must_change_password = true WHERE id = $1', [user.id]);
    expect((await say(chat, 'menyu'))[0].text.includes('Avval dasturga kirib'), 'password first');
    expectOk(await ctx.sa.post(`/users/${user.id}/reset-password`, { newPassword: 'Smoke-Pass-2027!' }), 'reset');
    await sql('UPDATE users SET must_change_password = false WHERE id = $1', [user.id]);
    expect((await say(chat, 'menyu'))[0].text.includes('faqat xodimlar'), 'reset closes it');
    await connect(login, chat);
    await sql("UPDATE users SET status = 'BLOCKED' WHERE id = $1", [user.id]);
    expect((await say(chat, 'menyu'))[0].text.includes('faqat xodimlar'), 'blocked at once');
    expect((await say(ctx.doctor, '🚪 Botdan uzish'))[0].text.includes('uzildi') && (await say(ctx.doctor, '🎫 Navbatim'))[0].text.includes('faqat xodimlar'), 'left by the bot');
    expectOk(await ctx.sa.delete('/staff-bot/link'), 'left by the profile');
    expect((await say(ctx.head, '📊 Bugungi hisobot'))[0].text.includes('faqat xodimlar'), 'closed');
    const rows = await sql("SELECT action FROM audit_logs WHERE module = 'staff-bot'");
    expect(rows.some((r) => r.action === 'CREATE') && rows.some((r) => r.action === 'DELETE'), 'audited');
  }],
]);
await app.close();
