// Regression for the checkout / payment flows that this feature refactors.
import { createPatient, expect, expectStatus, pickServices, registrar, runScenarios, sql, superAdmin } from './lib.mjs';

const ctx = {};

await runScenarios(
  'Checkout regression',
  [
    ['login + fixtures', async () => {
      ctx.reg = await registrar(); // STAFF + Registrator preset
      ctx.admin = await superAdmin();
      ctx.patient = await createPatient(ctx.reg);
      ctx.picks = await pickServices(ctx.reg, 2);
      const total = ctx.picks.reduce((sum, p) => sum + p.service.price, 0);
      ctx.body = {
        idempotencyKey: crypto.randomUUID(),
        patientId: ctx.patient.id,
        items: ctx.picks.map((p) => ({ serviceId: p.service.id, doctorId: p.doctor.id })),
        method: 'CASH',
        paidAmount: Math.round(total / 2),
      };
    }],
    ['checkout creates one ticket per doctor and a partial payment', async () => {
      const res = expectStatus(await ctx.reg.post('/registrations', ctx.body), 201, 'checkout');
      ctx.payment = res.data.payment;
      expect(res.data.tickets.length === 2, 'two tickets', res.data.tickets.map((t) => t.ticketNumber));
      expect(res.data.payment.status === 'PARTIALLY_PAID', 'partially paid', res.data.payment.status);
      expect(res.data.tickets.every((t) => t.services.length === 1), 'ticket services linked', res.data.tickets);
    }],
    ['the same idempotencyKey returns the same payment', async () => {
      const res = expectStatus(await ctx.reg.post('/registrations', ctx.body), 201, 'retry');
      expect(res.data.payment.id === ctx.payment.id, 'same payment id', res.data.payment.id);
    }],
    ['top-up pays the rest', async () => {
      const res = expectStatus(await ctx.reg.post(`/payments/${ctx.payment.id}/pay`, { amount: ctx.payment.remainingAmount, method: 'CARD' }), 200, 'pay');
      expect(res.data.status === 'PAID' && res.data.remainingAmount === 0, 'paid', res.data);
    }],
    ['CONTRACT checkout picks an organization contract by id', async () => {
      const open = expectStatus(await ctx.reg.get('/organization-contracts/options'), 200, 'contract options').data.find((o) => o.clientsCount === 0);
      expect(open, 'an organization contract without a client list (demo seed)');
      const body = { ...ctx.body, idempotencyKey: crypto.randomUUID(), method: 'CONTRACT', contractId: open.id, paidAmount: 0 };
      const res = expectStatus(await ctx.reg.post('/registrations', body), 201, 'contract checkout');
      expect(res.data.payment.contractId === open.id && res.data.receipt.contractNumber === open.contractNumber, 'payment on the contract', res.data.payment);
      expectStatus(await ctx.reg.post('/registrations', { ...body, idempotencyKey: crypto.randomUUID(), contractId: undefined, contractNumber: open.contractNumber }), 400, 'free contract number');
    }],
    ['admin partial refund keeps PAID', async () => {
      const res = expectStatus(await ctx.admin.post(`/payments/${ctx.payment.id}/refund`, { amount: 1000, reason: 'smoke test' }), 200, 'refund');
      expect(res.data.refundedAmount === 1000 && res.data.status === 'PAID', 'refund applied', res.data);
    }],
    ["a ticket left from yesterday joins the end of today's queue", async () => {
      const body = { ...ctx.body, idempotencyKey: crypto.randomUUID() };
      const old = expectStatus(await ctx.reg.post('/registrations', body), 201, 'checkout').data.tickets[0];
      await sql(`UPDATE queue_tickets SET queue_date = queue_date - 1, ticket_number = 'YD-' || sequence, created_at = created_at - interval '1 day' WHERE id = $1`, [old.id]);
      const before = Date.now();
      const moved = expectStatus(await ctx.reg.post(`/queues/${old.id}/move-to-today`), 200, 'move').data;
      expect(moved.ticketNumber !== old.ticketNumber && moved.status === 'WAITING', 'a new number of today', moved);
      expect(new Date(moved.createdAt).getTime() >= before - 60_000, 'the wait is counted from now, not from yesterday', moved.createdAt);
    }],
  ],
  ctx,
);
