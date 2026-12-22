// Permission-based realtime rooms (spec §3.8): a staff socket with APPOINTMENTS_VIEW / PAYMENTS_VIEW hears queue and
// payment events, a kiosk socket (no permissions) hears only the public board.
//   node test/smoke/realtime-rooms.mjs [staffLogin=manager01]      (API_BASE as in lib.mjs)
import { io } from 'socket.io-client';
import { API, client, createPatient, expect, expectStatus, login, pickServices, runScenarios } from './lib.mjs';

const WS_URL = `${API.replace(/\/api\/v\d+\/?$/, '')}/realtime`;
const staffLogin = process.argv[2] ?? 'manager01';
const ctx = { events: { staff: [], kiosk: [] } };

const connect = (token, bucket) =>
  new Promise((resolve, reject) => {
    const socket = io(WS_URL, { auth: { token }, transports: ['websocket'], reconnection: false });
    socket.onAny((event, payload) => bucket.push({ event, payload }));
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });

const waitFor = async (bucket, predicate, ms = 5000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (bucket.some(predicate)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};

await runScenarios(
  `Realtime rooms (${staffLogin})`,
  [
    ['connect staff and kiosk sockets', async () => {
      const staffToken = await login(staffLogin);
      ctx.staff = client(staffToken);
      ctx.staffSocket = await connect(staffToken, ctx.events.staff);
      ctx.kioskSocket = await connect(await login('panel01'), ctx.events.kiosk);
      // let the server finish the async room joins
      await new Promise((r) => setTimeout(r, 300));
    }],
    ['checkout → staff socket gets queue:updated and payment:updated', async () => {
      const patient = await createPatient(ctx.staff);
      const [pick] = await pickServices(ctx.staff, 1);
      const res = expectStatus(await ctx.staff.post('/registrations', {
        idempotencyKey: crypto.randomUUID(),
        patientId: patient.id,
        items: [{ serviceId: pick.service.id, doctorId: pick.doctor.id }],
        method: 'CASH',
        paidAmount: pick.service.price,
      }), 201, 'checkout');
      ctx.paymentId = res.data.payment.id;
      ctx.ticketId = res.data.tickets[0].id;
      expect(await waitFor(ctx.events.staff, (e) => e.event === 'queue:updated' && e.payload.ticketId === ctx.ticketId), 'queue:updated', ctx.events.staff);
      expect(await waitFor(ctx.events.staff, (e) => e.event === 'payment:updated' && e.payload.id === ctx.paymentId), 'payment:updated', ctx.events.staff);
    }],
    ['kiosk socket hears the board but not payments', async () => {
      expect(await waitFor(ctx.events.kiosk, (e) => e.event === 'queue:updated' && e.payload.ticketId === ctx.ticketId), 'board queue:updated', ctx.events.kiosk);
      expect(!ctx.events.kiosk.some((e) => e.event === 'payment:updated'), 'no payment:updated for kiosk', ctx.events.kiosk);
    }],
  ],
  ctx,
);
ctx.staffSocket?.close();
ctx.kioskSocket?.close();
