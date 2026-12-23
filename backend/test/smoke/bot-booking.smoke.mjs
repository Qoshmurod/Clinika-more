// Booking in the Telegram bot against the real database, with Telegram's API replaced by a recorder.
//   npm run build && node test/smoke/bot-booking.smoke.mjs     (needs the .env variables and a running API with the demo seed)
import { createRequire } from 'node:module';
import { createPatient, expect, expectOk, expectStatus, registrar, runScenarios, sql, superAdmin } from './lib.mjs';

const require = createRequire(import.meta.url);
const { NestFactory } = require('@nestjs/core');
const { Bot } = require('grammy');
const { AppModule } = require('../../dist/app.module');
const { TelegramBotService } = require('../../dist/modules/telegram-bot/telegram-bot.service');
const { runAsSystem } = require('../../dist/common/branch-scope/branch-scope');
const { BookingNotices } = require('../../dist/modules/telegram-bot/booking-notices');

process.env.TELEGRAM_BOT_TOKEN = '';
const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
const notices = app.get(BookingNotices);
const calls = [];
const bot = new Bot('1:x', { botInfo: { id: 1, is_bot: true, first_name: 'b', username: 'b', can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false } });
bot.api.config.use(async (_prev, method, payload) => {
  calls.push({ method, ...payload });
  return { ok: true, result: { message_id: calls.length, date: 0, chat: { id: 1, type: 'private' } } };
});
// as in TelegramBotService: the bot itself sees every branch
bot.use((_ctx, next) => runAsSystem(next));
app.get(TelegramBotService)['conversation'].register(bot);

let update = 0;
const person = (id) => ({ id, is_bot: false, first_name: 'T' });
const chat = (id) => ({ id, type: 'private', first_name: 'T' });
/** Sends an update and returns the messages the bot answered with. */
async function send(id, part) {
  const from = calls.length;
  await bot.handleUpdate({ update_id: ++update, ...part(person(id), chat(id)) });
  return calls.slice(from).filter((c) => c.method === 'sendMessage' || c.method === 'editMessageText');
}
const say = (id, text) => send(id, (from, c) => ({ message: { message_id: 1, date: 0, from, chat: c, text } }));
const share = (id, phone) => send(id, (from, c) => ({ message: { message_id: 1, date: 0, from, chat: c, contact: { phone_number: phone, first_name: 'T', user_id: id } } }));
const tap = (id, data) => send(id, (from, c) => ({ callback_query: { id: '1', from, chat_instance: '1', data, message: { message_id: 1, date: 0, chat: c, text: 'x' } } }));
const buttons = (m) => (m?.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data);
const find = (m, prefix) => buttons(m).find((d) => d.startsWith(prefix));

const uid = () => Math.floor(Math.random() * 1e9) + 1e9;
const tail = () => String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
const ctx = { user: uid(), other: uid(), phone: `+99890${tail()}`, otherPhone: `+99891${tail()}` };

/** Taps through doctor, day and time; returns the message that follows. */
async function chooseTime(user, index = 0) {
  await say(user, '📅 Qabulga yozilish');
  const [days] = await tap(user, `bk:doc:${ctx.doctor}`);
  // not today: a reminder test below needs the coming hours free
  const [times] = await tap(user, buttons(days).filter((d) => d.startsWith('bk:day:'))[1]);
  const [next] = await tap(user, buttons(times).filter((d) => d.startsWith('bk:time:'))[index]);
  return next;
}

await runScenarios('bot booking', [
  ['the button appears only while a doctor takes online bookings', async () => {
    ctx.sa = await superAdmin();
    ctx.reg = await registrar();
    await sql('UPDATE doctor_booking_settings SET online = false');
    const [{ id }] = await sql("SELECT d.id FROM doctors d JOIN users u ON u.id = d.user_id WHERE u.login = 'doctor01'");
    ctx.doctor = id;
    await sql("DELETE FROM appointments WHERE doctor_id = $1 AND status = 'BOOKED'", [id]);
    await sql('DELETE FROM doctor_schedule_exceptions WHERE doctor_id = $1', [id]);
    await tap(ctx.user, 'lang:uz');
    const menu = (m) => JSON.stringify(m.at(-1).reply_markup?.keyboard ?? '');
    expect(!menu(await say(ctx.user, '/start')).includes('yozilish'), 'hidden');
    expectOk(await ctx.sa.put(`/appointments/settings/${id}`, { enabled: true, online: true, slotMinutes: 30, breakStart: '13:00', breakEnd: '14:00', horizonDays: 14 }), 'settings');
    expect(menu(await say(ctx.user, '/start')).includes('yozilish'), 'shown');
  }],

  ['booking waits for the phone number, then for a proper name', async () => {
    const asked = await say(ctx.user, '📅 Qabulga yozilish');
    expect(asked.length === 1 && asked[0].text.includes('Raqamni yuborish'), 'asks for the number', asked);
    const linked = await share(ctx.user, ctx.phone);
    expect(find(linked.at(-1), 'bk:doc:') === `bk:doc:${ctx.doctor}`, 'continues with doctors', linked);
    const who = await chooseTime(ctx.user);
    expect(who.text.includes('familiya va ismini'), 'unknown number: asks for a name', who);
    expect((await say(ctx.user, 'Aziz'))[0].text.includes('to‘liq'), 'one word is not enough');
    const [confirm] = await say(ctx.user, 'Karimov Aziz');
    expect(confirm.text.includes('Karimov Aziz') && find(confirm, 'bk:ok'), 'summary', confirm);
    const [done] = await tap(ctx.user, 'bk:ok');
    expect(done.text.startsWith('✅ Siz qabulga yozildingiz'), 'booked', done);
    expect((await tap(ctx.user, 'bk:ok'))[0].text.includes('eskirgan'), 'second tap books nothing');
    const rows = await sql('SELECT id, source, patient_id FROM appointments WHERE contact_phone = $1', [ctx.phone]);
    expect(rows.length === 1 && rows[0].source === 'TELEGRAM' && !rows[0].patient_id, 'one row', rows);
    ctx.booking = rows[0].id;
  }],

  ['a registered patient is chosen by a button; strangers cannot be', async () => {
    const patient = await createPatient(ctx.reg);
    await sql('UPDATE patients SET phone = $2 WHERE id = $1', [patient.id, ctx.otherPhone]);
    const stranger = await createPatient(ctx.reg);
    await share(ctx.other, ctx.otherPhone);
    const who = await chooseTime(ctx.other);
    expect(find(who, `bk:who:${patient.id}`), 'own patient offered', who);
    expect((await tap(ctx.other, `bk:who:${stranger.id}`))[0].text.includes('eskirgan'), 'someone else refused');
    await chooseTime(ctx.other);
    await tap(ctx.other, `bk:who:${patient.id}`);
    await tap(ctx.other, 'bk:ok');
    const [row] = await sql('SELECT patient_id FROM appointments WHERE contact_phone = $1', [ctx.otherPhone]);
    expect(row?.patient_id === patient.id, 'linked to the patient', row);
  }],

  ['someone else’s booking cannot be seen, confirmed or cancelled', async () => {
    for (const action of ['ask', 'come', 'cancel']) expect((await tap(ctx.other, `ap:${action}:${ctx.booking}`))[0].text.includes('topilmadi'), action);
    const [row] = await sql('SELECT status, confirmed_at FROM appointments WHERE id = $1', [ctx.booking]);
    expect(row.status === 'BOOKED' && !row.confirmed_at, 'untouched', row);
  }],

  ['at most three online bookings per number', async () => {
    for (let i = 0; i < 2; i++) {
      await chooseTime(ctx.user);
      await say(ctx.user, 'Karimov Aziz');
      await tap(ctx.user, 'bk:ok');
    }
    await chooseTime(ctx.user);
    await say(ctx.user, 'Karimov Aziz');
    expect((await tap(ctx.user, 'bk:ok'))[0].text.includes('3 tadan'), 'fourth refused');
  }],

  ['a time taken meanwhile is refused and other days are offered', async () => {
    const next = await chooseTime(ctx.other);
    const patientButton = find(next, 'bk:who:');
    const [confirm] = await tap(ctx.other, patientButton);
    const [, d, time] = /(\d\d\.\d\d\.\d{4}).*?(\d\d:\d\d)/.exec(confirm.text);
    const day = d.split('.').reverse().join('-');
    const slot = expectOk(await ctx.reg.get(`/appointments/slots?doctorId=${ctx.doctor}&date=${day}`), 'slots').data.slots.find((s) => s.time === time);
    expectStatus(await ctx.reg.post('/appointments', { doctorId: ctx.doctor, startsAt: slot.startsAt, contactName: 'Tezkor Bemor', contactPhone: '+998901112233' }), 201, 'reception is faster');
    const answers = await tap(ctx.other, 'bk:ok');
    expect(answers[0].text.includes('band bo‘lib qoldi') && find(answers[1], 'bk:day:'), 'taken', answers);
  }],

  ['reminders: once per time, with an answer that is stored', async () => {
    await sql("UPDATE appointments SET starts_at = date_trunc('minute', now()) + interval '90 minutes', ends_at = date_trunc('minute', now()) + interval '91 minutes' WHERE id = $1", [ctx.booking]);
    const mine = () => calls.filter((c) => c.method === 'sendMessage' && c.chat_id === ctx.user && c.text.startsWith('⏰'));
    await runAsSystem(() => notices.remind(bot));
    await runAsSystem(() => notices.remind(bot));
    expect(mine().length === 1 && find(mine()[0], 'ap:come:') === `ap:come:${ctx.booking}`, 'one reminder', mine());
    expect((await sql("SELECT kind FROM appointment_reminders WHERE appointment_id = $1 AND sent_at IS NOT NULL", [ctx.booking]))[0]?.kind === 'HOURS', 'stored as sent');
    await tap(ctx.user, `ap:come:${ctx.booking}`);
    const [row] = await sql('SELECT confirmed_at FROM appointments WHERE id = $1', [ctx.booking]);
    expect(row.confirmed_at, 'confirmed', row);
  }],

  ['the clinic’s changes are told, the patient’s own cancel is stored', async () => {
    const before = calls.length;
    await runAsSystem(() => notices.changed(bot, { id: ctx.booking, kind: 'MOVED' }));
    expect(calls.length === before + 1 && calls.at(-1).chat_id === ctx.user && calls.at(-1).text.startsWith('🔁'), 'moved notice', calls.slice(before));
    const listed = await say(ctx.user, '🗓 Yozilganlarim');
    expect(listed.length === 3, 'three bookings listed', listed.length);
    expect(find((await tap(ctx.user, `ap:ask:${ctx.booking}`))[0], 'ap:cancel:'), 'asks first');
    expect((await tap(ctx.user, `ap:cancel:${ctx.booking}`))[0].text.includes('bekor qilindi'), 'cancelled');
    const [row] = await sql('SELECT status, cancel_reason FROM appointments WHERE id = $1', [ctx.booking]);
    expect(row.status === 'CANCELLED' && row.cancel_reason, 'stored', row);
  }],
]);
await app.close();
