// Appointments: free slots, booking, double booking, moving, special days, check-in at checkout, permissions.
//   node test/smoke/appointments.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { asUser, createPatient, expect, expectOk, expectStatus, pickServices, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const TZ_OFFSET = '+05:00';
const day = (shift) => new Date(Date.now() + 5 * 3_600_000 + shift * 86_400_000).toISOString().slice(0, 10);
const slots = async (date, extra = '') => expectOk(await ctx.reg.get(`/appointments/slots?doctorId=${ctx.doctor.id}&date=${date}${extra}`), 'slots').data;
const book = (startsAt, over = {}) =>
  ctx.reg.post('/appointments', { doctorId: ctx.doctor.id, startsAt, contactName: `Smoke ${uid()}`, contactPhone: '+998901112233', ...over });
const at = (date, time) => new Date(`${date}T${time}:00${TZ_OFFSET}`).toISOString();

const scenarios = [
  ['settings: off by default, weekly hours and break make the slots', async () => {
    ctx.sa = await superAdmin();
    ctx.reg = await registrar();
    const [pick] = await pickServices(ctx.sa, 1);
    ctx.doctor = pick.doctor;
    ctx.service = pick.service;
    await sql('DELETE FROM appointments WHERE doctor_id = $1', [ctx.doctor.id]);
    await sql('DELETE FROM doctor_schedule_exceptions WHERE doctor_id = $1', [ctx.doctor.id]);
    await sql('DELETE FROM doctor_booking_settings WHERE doctor_id = $1', [ctx.doctor.id]);
    expectStatus(await ctx.reg.get(`/appointments/slots?doctorId=${ctx.doctor.id}&date=${day(1)}`), 400, 'not enabled');
    const every = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, { start: '09:00', end: '12:00' }]));
    expectOk(await ctx.sa.patch(`/doctors/${ctx.doctor.id}`, { workSchedule: every }), 'schedule');
    const settings = { enabled: true, online: true, slotMinutes: 30, breakStart: '10:00', breakEnd: '10:30', horizonDays: 14 };
    expectStatus(await ctx.sa.put(`/appointments/settings/${ctx.doctor.id}`, { ...settings, breakEnd: null }), 400, 'half a break');
    expectStatus(await ctx.reg.put(`/appointments/settings/${ctx.doctor.id}`, settings), 403, 'registrar cannot change settings');
    expectOk(await ctx.sa.put(`/appointments/settings/${ctx.doctor.id}`, settings), 'settings');
    const free = await slots(day(1));
    expect(free.slots.map((s) => s.time).join() === '09:00,09:30,10:30,11:00,11:30', 'slots', free);
    expect(free.slots[0].startsAt === at(day(1), '09:00'), 'timezone', free.slots[0]);
    expect((await slots(day(15))).slots.length === 0, 'beyond the horizon');
    expect(expectOk(await ctx.reg.get('/appointments/doctors'), 'doctors').data.some((d) => d.id === ctx.doctor.id && d.services.length), 'bookable doctor');
  }],

  ['booking: slot disappears, wrong and taken times are refused', async () => {
    const a = expectStatus(await book(at(day(1), '09:00')), 201, 'book').data;
    expect(a.status === 'BOOKED' && a.patient === null && a.contactPhone === '+998901112233', 'view', a);
    ctx.a = a;
    expect(expectStatus(await book(at(day(1), '09:00')), 409, 'taken').error.code === 'SLOT_TAKEN', 'code');
    for (const time of ['09:10', '10:00', '12:00', '08:30']) expectStatus(await book(at(day(1), time)), 409, `time ${time}`);
    expectStatus(await book(at(day(-1), '09:00')), 409, 'past');
    expectStatus(await book(at(day(1), '09:30'), { contactPhone: undefined }), 400, 'no phone');
    expect(!(await slots(day(1))).slots.some((s) => s.time === '09:00'), 'slot is gone');
    expect((await slots(day(1), `&exceptId=${a.id}`)).slots.some((s) => s.time === '09:00'), 'own slot is free while moving');
  }],

  ['two registrars at once: one booking', async () => {
    const res = await Promise.all(Array.from({ length: 6 }, () => book(at(day(2), '11:00'))));
    expect(res.filter((r) => r.status === 201).length === 1 && res.filter((r) => r.status === 409).length === 5, 'race', res.map((r) => r.status));
  }],

  ['move, cancel, reuse of the slot', async () => {
    const moved = expectOk(await ctx.reg.patch(`/appointments/${ctx.a.id}`, { doctorId: ctx.doctor.id, startsAt: at(day(1), '11:00'), note: 'x' }), 'move').data;
    expect(moved.startsAt === at(day(1), '11:00') && moved.note === 'x', 'moved', moved);
    expect((await slots(day(1))).slots.some((s) => s.time === '09:00'), 'old slot is free');
    expectStatus(await ctx.reg.post(`/appointments/${ctx.a.id}/no-show`), 400, 'no-show before its time');
    expectOk(await ctx.reg.post(`/appointments/${ctx.a.id}/cancel`, { reason: 'sabab' }), 'cancel');
    expectStatus(await ctx.reg.post(`/appointments/${ctx.a.id}/cancel`), 409, 'cancel twice');
    expectStatus(await book(at(day(1), '11:00')), 201, 'slot again');
  }],

  ['special day: other hours, day off, bookings left outside are counted', async () => {
    const d = day(2);
    const set = (body) => ctx.sa.put(`/appointments/settings/${ctx.doctor.id}/days`, { day: d, ...body });
    expect(expectOk(await set({ startTime: '09:00', endTime: '10:00' }), 'short day').data.affected === 1, 'affected');
    expect((await slots(d)).slots.map((s) => s.time).join() === '09:00,09:30', 'short day slots');
    expectOk(await set({ note: 'Ta’til' }), 'day off');
    expect((await slots(d)).hours === null, 'day off');
    expectOk(await ctx.sa.delete(`/appointments/settings/${ctx.doctor.id}/days/${d}`), 'remove');
    expect((await slots(d)).slots.length === 4, 'back to the weekly hours');
  }],

  ['check-in: today only, links patient, payment and ticket', async () => {
    const patient = await createPatient(ctx.reg);
    const checkout = (appointmentId, over = {}) =>
      ctx.reg.post('/registrations', {
        idempotencyKey: crypto.randomUUID(),
        appointmentId,
        patientId: patient.id,
        items: [{ serviceId: ctx.service.id, doctorId: ctx.doctor.id }],
        method: 'CASH',
        paidAmount: 0,
        ...over,
      });
    const tomorrow = expectStatus(await book(at(day(1), '09:30'), { patientId: patient.id, contactPhone: undefined, serviceId: ctx.service.id }), 201, 'tomorrow').data;
    expect(tomorrow.patient.id === patient.id && tomorrow.contactPhone === patient.phone, 'patient contact', tomorrow);
    expectStatus(await checkout(tomorrow.id), 400, 'not today');
    // today's booking, whatever the hour the test runs at
    const [{ id }] = await sql(
      `INSERT INTO appointments (doctor_id, contact_name, contact_phone, starts_at, ends_at) VALUES ($1, 'Smoke', '+998901112233', now() - interval '1 minute', now()) RETURNING id`,
      [ctx.doctor.id],
    );
    const walkIn = expectStatus(await checkout(undefined, { patientId: (await createPatient(ctx.reg)).id }), 201, 'walk-in').data.tickets[0].ticketNumber;
    const done = expectStatus(await checkout(id), 201, 'checkout').data;
    expect(done.tickets.length === 1 && done.tickets[0].appointmentAt, 'ticket has the booked time', done.tickets);
    const a = expectOk(await ctx.reg.get(`/appointments/${id}`), 'read').data;
    expect(a.status === 'ARRIVED' && a.patient.id === patient.id, 'arrived', a);
    expectStatus(await checkout(id), 409, 'second check-in');
    const board = expectOk(await ctx.reg.get('/queues/board'), 'board').data;
    const numbers = board.waiting.map((w) => w.ticketNumber);
    const due = numbers.indexOf(done.tickets[0].ticketNumber);
    const walk = numbers.indexOf(walkIn); // -1: the board shows only the first tickets
    expect(due >= 0 && (walk < 0 || due < walk), 'the due booking goes before an earlier walk-in', numbers);
    expectStatus(await ctx.sa.delete(`/patients/${patient.id}`), 409, 'a patient with history stays');
  }],

  ['a doctor sees only their own bookings; the kiosk none', async () => {
    const users = expectOk(await ctx.sa.get('/users?role=DOCTOR&limit=100'), 'users').data;
    const own = users.find((u) => u.id === ctx.doctor.userId);
    const other = users.find((u) => u.id !== ctx.doctor.userId);
    const mine = expectOk(await (await asUser(own.login)).get('/appointments?limit=100'), 'own').data;
    expect(mine.length > 0 && mine.every((a) => a.doctor.id === ctx.doctor.id), 'own list', mine.length);
    const theirs = expectOk(await (await asUser(other.login)).get(`/appointments?limit=100&doctorId=${ctx.doctor.id}`), 'other').data;
    expect(theirs.every((a) => a.doctor.id !== ctx.doctor.id), 'another doctor');
    const kiosk = await asUser('panel01');
    expectStatus(await kiosk.get('/appointments'), 403, 'kiosk');
    expectStatus(await (await asUser(own.login)).post('/appointments', {}), 403, 'doctor cannot book');
  }],
];

await runScenarios('appointments', scenarios, ctx);
