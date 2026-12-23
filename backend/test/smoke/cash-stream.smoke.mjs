// Stream A (Kassa): TRANSFER, payment soft delete, payment edit, day close — needs the demo seed:
//   node test/smoke/cash-stream.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import ExcelJS from 'exceljs';
import { formData } from './fixtures.mjs';
import { createPatient, expect, expectStatus, manager, pickServices, registrar, runScenarios, superAdmin, uid } from './lib.mjs';

const ctx = {};
const round = (n) => Math.round(n * 100) / 100;

const revenueToday = async (api) => expectStatus(await api.get('/reports/dashboard'), 200, 'dashboard').data.today.revenue;

/** One checkout for the smoke patient; `picks` = [{ service, doctor }]. */
const checkout = async (api, { picks, method = 'CASH', paidAmount, patientId = ctx.patient.id, contractId = ctx.orgContract?.id, label = 'checkout' }) => {
  const total = picks.reduce((sum, p) => sum + p.service.price, 0);
  const res = expectStatus(await api.post('/registrations', {
    idempotencyKey: crypto.randomUUID(),
    patientId,
    items: picks.map((p) => ({ serviceId: p.service.id, doctorId: p.doctor.id })),
    method,
    paidAmount: paidAmount ?? total,
    ...(method === 'CONTRACT' ? { contractId } : {}),
  }), 201, label);
  return res.data;
};

/** A real organization contract (multipart create, CONTRACTS_MANAGE) — `fields` e.g. { isActive: false }. */
const createOrgContract = async (prefix, fields = {}) =>
  expectStatus(
    await ctx.mgr.upload('/organization-contracts', formData({ contractNumber: `${prefix}-${uid()}`, organization: `Smoke ${prefix} MChJ`, ...fields })),
    201,
    `organization contract ${prefix}`,
  ).data.contract;
const orgContract = async (id) => expectStatus(await ctx.mgr.get(`/organization-contracts/${id}`), 200, 'organization contract').data;

/** Completes whatever the doctor has IN_PROGRESS today so `start` is possible (left over by an interrupted run). Visits are the super admin's / doctor's (ruling R1). */
const freeDoctor = async (doctorId) => {
  const busy = expectStatus(await ctx.mgr.get(`/queues?doctorId=${doctorId}&status=IN_PROGRESS&limit=10`), 200, 'busy tickets').data;
  for (const t of busy) expectStatus(await ctx.sa.post(`/queues/${t.id}/complete`, {}), 200, 'complete leftover');
};

const ticketStatus = async (id) => expectStatus(await ctx.mgr.get(`/queues/${id}`), 200, 'ticket').data.status;

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const dayView = async (query = '') => expectStatus(await ctx.mgr.get(`/day-close?date=${ctx.today}${query}`), 200, 'day-close').data;
const dayPayment = (view, id) => view.payments.find((p) => p.paymentId === id);
const shiftDay = (day, n) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Reopens today if a closure is left over (a failed earlier run) — the smoke must be repeatable on the same day. */
const reopenToday = async () => {
  const view = await dayView();
  if (view.closure) expectStatus(await ctx.sa.delete(`/day-close/${ctx.today}`), 200, 'reopen leftover');
};

const task9 = [
  ['login + fixtures', async () => {
    ctx.mgr = await manager(); // all 27 codes
    ctx.reg = await registrar(); // no PAYMENTS_EDIT / PAYMENTS_DELETE / DAY_CLOSE
    ctx.sa = await superAdmin();
    ctx.patient = await createPatient(ctx.reg);
    ctx.picks = await pickServices(ctx.reg, 2);
    ctx.orgContract = await createOrgContract('SMOKE-A'); // no client list: any patient may pay by it
    // a run that failed half-way may have left today closed — edits below need it open
    ctx.today = expectStatus(await ctx.mgr.get('/day-close'), 200, 'day-close today').data.date;
    await reopenToday();
  }],
  ['TRANSFER checkout is PAID and shows in revenue.transfer', async () => {
    const before = await revenueToday(ctx.mgr);
    expect(typeof before.transfer === 'number', 'revenue.transfer exists', before);
    const res = await checkout(ctx.reg, { picks: ctx.picks.slice(0, 1), method: 'TRANSFER', label: 'TRANSFER checkout' });
    expect(res.payment.status === 'PAID' && res.payment.method === 'TRANSFER', 'paid by transfer', res.payment);
    expect(res.receipt.method === 'TRANSFER', 'receipt method', res.receipt);
    const after = await revenueToday(ctx.mgr);
    expect(round(after.transfer - before.transfer) === res.payment.totalAmount, 'revenue.transfer grows by the payment', { before, after });
    expect(round(after.total - before.total) === res.payment.totalAmount, 'total grows by the payment', { before, after });
    const methods = expectStatus(await ctx.mgr.get('/reports/dashboard'), 200, 'dashboard').data.paymentMethods.map((m) => m.method);
    expect(methods.includes('TRANSFER'), 'payment method stats include TRANSFER', methods);
    const pdf = await ctx.reg.raw(`/payments/${res.payment.id}/receipt/pdf`);
    expect(pdf.status === 200 && pdf.buffer.length > 500, 'receipt pdf with TRANSFER', pdf.status);
    ctx.transferPayment = res.payment;
  }],
  ['delete needs PAYMENTS_DELETE and a reason', async () => {
    expectStatus(await ctx.reg.delete(`/payments/${ctx.transferPayment.id}`, { reason: 'smoke' }), 403, 'registrar delete');
    expectStatus(await ctx.mgr.delete(`/payments/${ctx.transferPayment.id}`, {}), 400, 'delete without reason');
    expectStatus(await ctx.mgr.delete(`/payments/${ctx.transferPayment.id}`, { reason: 'x' }), 400, 'reason too short');
  }],
  ['delete payment: tickets cancelled, payment 404, dashboard revenue drops by its amount', async () => {
    const res = await checkout(ctx.reg, { picks: ctx.picks, method: 'CASH', label: 'checkout to delete' });
    const before = await revenueToday(ctx.mgr);
    const del = expectStatus(await ctx.mgr.delete(`/payments/${res.payment.id}`, { reason: 'Smoke: xato kiritilgan' }), 200, 'delete');
    ctx.deletedPaymentId = res.payment.id;
    expect(del.data?.ok === true, 'ok: true', del.body);
    expectStatus(await ctx.mgr.get(`/payments/${res.payment.id}`), 404, 'deleted payment');
    expectStatus(await ctx.mgr.delete(`/payments/${res.payment.id}`, { reason: 'again' }), 404, 'second delete');
    expectStatus(await ctx.reg.post(`/payments/${res.payment.id}/pay`, { amount: 1, method: 'CASH' }), 404, 'top-up of a deleted payment');
    for (const t of res.tickets) expect((await ticketStatus(t.id)) === 'CANCELLED', `ticket ${t.ticketNumber} cancelled`);
    const after = await revenueToday(ctx.mgr);
    expect(round(before.total - after.total) === res.payment.totalAmount, 'revenue drops by the payment', { before, after });
    expect(round(before.cash - after.cash) === res.payment.totalAmount, 'cash drops by the payment', { before, after });
    const list = expectStatus(await ctx.mgr.get(`/payments?search=${res.payment.receiptNumber}`), 200, 'list').data;
    expect(list.length === 0, 'not in /payments', list.map((p) => p.receiptNumber));
    const report = expectStatus(await ctx.mgr.get(`/reports/payments?patientId=${ctx.patient.id}&limit=100`), 200, 'payments report');
    expect(!report.data.items.some((p) => p.id === res.payment.id), 'not in /reports/payments', report.data.items.map((p) => p.receiptNumber));
    const history = expectStatus(await ctx.mgr.get(`/patients/${ctx.patient.id}/history`), 200, 'history').data;
    expect(!history.payments.some((p) => p.id === res.payment.id), 'not in patient history', history.payments.map((p) => p.receiptNumber));
    const audit = expectStatus(await ctx.sa.get(`/audit?module=payments&entityId=${res.payment.id}&limit=10`), 200, 'audit').data;
    expect(audit.some((a) => a.action === 'DELETE'), 'DELETE audited', audit.map((a) => a.action));
  }],
  ['delete with IN_PROGRESS ticket → 409 TICKETS_IN_PROGRESS', async () => {
    const pick = ctx.picks[0];
    const res = await checkout(ctx.reg, { picks: [pick], method: 'CARD', label: 'checkout for a visit' });
    const ticket = res.tickets[0];
    await freeDoctor(pick.doctor.id);
    expectStatus(await ctx.mgr.post(`/queues/${ticket.id}/call`), 200, 'call');
    expectStatus(await ctx.mgr.post(`/queues/${ticket.id}/start`), 403, 'start by APPOINTMENTS_MANAGE (ruling R1)');
    expectStatus(await ctx.sa.post(`/queues/${ticket.id}/start`), 200, 'start');
    const conflict = expectStatus(await ctx.mgr.delete(`/payments/${res.payment.id}`, { reason: 'Smoke: ko‘rik davomida' }), 409, 'delete in progress');
    expect(conflict.error?.code === 'TICKETS_IN_PROGRESS', 'code TICKETS_IN_PROGRESS', conflict.error);
    // a finished visit stays; the payment can go
    expectStatus(await ctx.mgr.post(`/queues/${ticket.id}/complete`, { diagnosis: 'smoke' }), 403, 'complete by APPOINTMENTS_MANAGE (ruling R1)');
    expectStatus(await ctx.sa.post(`/queues/${ticket.id}/complete`, { diagnosis: 'smoke' }), 200, 'complete');
    expectStatus(await ctx.mgr.delete(`/payments/${res.payment.id}`, { reason: 'Smoke: ko‘rikdan keyin' }), 200, 'delete after the visit');
    expect((await ticketStatus(ticket.id)) === 'COMPLETED', 'completed ticket stays');
  }],
  ['delete patient-contract payment → 409 CONTRACT_PAYMENT_LOCKED', async () => {
    const [a] = ctx.picks;
    const draft = expectStatus(await ctx.reg.post('/patient-contracts', {
      patientId: ctx.patient.id, diagnosis: 'Smoke: kassa oqimi', items: [{ serviceId: a.service.id, quantity: 1 }],
    }), 201, 'contract draft').data;
    const active = expectStatus(await ctx.reg.post(`/patient-contracts/${draft.id}/activate`, {}), 200, 'activate').data;
    ctx.contractPaymentId = active.payment.id;
    const res = expectStatus(await ctx.mgr.delete(`/payments/${active.payment.id}`, { reason: 'Smoke: shartnoma' }), 409, 'delete contract payment');
    expect(res.error?.code === 'CONTRACT_PAYMENT_LOCKED', 'code CONTRACT_PAYMENT_LOCKED', res.error);
  }],
];

const getPayment = async (id) => expectStatus(await ctx.mgr.get(`/payments/${id}`), 200, 'payment').data;
const lineKeys = (lines) => lines.map((l) => `${l.serviceId}:${l.doctorId}`).sort().join();
const linesOf = (picks) => picks.map((p) => ({ serviceId: p.service.id, doctorId: p.doctor.id }));
const priceOf = (picks) => picks.reduce((sum, p) => sum + p.service.price, 0);

/** A payment is self-consistent: totals = items, paid = movements, status / remaining follow, tickets cover the items. */
const expectConsistent = (p, label) => {
  const items = p.items.reduce((sum, i) => sum + i.amount, 0);
  const paid = (p.transactions ?? []).reduce((sum, t) => sum + (t.type === 'PAYMENT' ? t.amount : 0), 0);
  expect(round(items) === p.totalAmount, `${label}: total = items`, p);
  expect(round(paid) === p.paidAmount, `${label}: paid = movements`, p);
  expect(round(p.totalAmount - p.paidAmount) === p.remainingAmount || (p.paidAmount >= p.totalAmount && p.remainingAmount === 0), `${label}: remaining`, p);
  const live = (p.queueTickets ?? []).filter((t) => t.status !== 'CANCELLED');
  const doctors = new Set(p.items.map((i) => i.doctorId));
  expect(live.length === doctors.size, `${label}: one live ticket per doctor`, { tickets: p.queueTickets, doctors: [...doctors] });
};

/** Organization contract id for CONTRACT edits (the fixture's open contract) + one CONTRACT checkout on it. */
const contractIdForSmoke = async () => {
  if (!ctx.contractCheckout) {
    const res = await checkout(ctx.reg, { picks: ctx.picks.slice(0, 1), method: 'CONTRACT', paidAmount: 0, label: 'contract checkout' });
    expect(res.payment.contract?.id === ctx.orgContract.id, 'checkout on the organization contract', res.payment.contract);
    ctx.contractCheckout = res.payment;
  }
  return ctx.orgContract.id;
};

const task10 = [
  ['edit needs PAYMENTS_EDIT and a reason', async () => {
    const res = await checkout(ctx.reg, { picks: ctx.picks.slice(0, 1), method: 'CASH', label: 'checkout to edit' });
    ctx.editPayment = res.payment;
    expectStatus(await ctx.reg.patch(`/payments/${res.payment.id}`, { reason: 'smoke', method: 'CARD' }), 403, 'registrar edit');
    expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, { method: 'CARD' }), 400, 'edit without reason');
    expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, { reason: 'Smoke: hech narsa' }), 400, 'nothing to change');
    expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, { reason: 'Smoke: ortiqcha', paidAmount: res.payment.totalAmount + 1 }), 400, 'paid above total');
  }],
  ['edit amount+method: one movement updated in place, revenue by method moves', async () => {
    const before = await getPayment(ctx.editPayment.id);
    const tx = before.transactions[0];
    const revenue = await revenueToday(ctx.mgr);
    const half = Math.round(before.totalAmount / 2);
    const res = expectStatus(await ctx.mgr.patch(`/payments/${before.id}`, { reason: 'Smoke: karta bilan to‘lagan', method: 'CARD', paidAmount: half }), 200, 'edit');
    const p = res.data;
    expect(p.method === 'CARD' && p.paidAmount === half && p.status === 'PARTIALLY_PAID' && p.remainingAmount === p.totalAmount - half, 'payment updated', p);
    expect(p.transactions.length === 1 && p.transactions[0].id === tx.id, 'same movement', p.transactions);
    expect(p.transactions[0].method === 'CARD' && p.transactions[0].amount === half, 'movement corrected', p.transactions[0]);
    expect(p.transactions[0].createdAt === tx.createdAt && p.transactions[0].createdBy?.id === tx.createdBy?.id, 'date and author kept', p.transactions[0]);
    expect(p.editReason === 'Smoke: karta bilan to‘lagan' && p.editedAt && p.editedBy?.id, 'edited fields', p);
    expectConsistent(p, 'after edit');
    const after = await revenueToday(ctx.mgr);
    expect(round(revenue.cash - after.cash) === before.totalAmount, 'cash leaves', { revenue, after });
    expect(round(after.card - revenue.card) === half, 'card gets the corrected amount', { revenue, after });
    const audit = expectStatus(await ctx.sa.get(`/audit?module=payments&entityId=${p.id}&action=UPDATE&limit=5`), 200, 'audit').data;
    const row = audit.find((a) => a.action === 'UPDATE');
    expect(row?.oldValue?.method === 'CASH' && row?.newValue?.method === 'CARD' && row?.newValue?.paidAmount === half, 'UPDATE audited with old/new', row);
  }],
  ['edit an unpaid payment: the new movement gets the payment date', async () => {
    const res = await checkout(ctx.reg, { picks: ctx.picks.slice(0, 1), method: 'CASH', paidAmount: 0, label: 'unpaid checkout' });
    const p = expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, { reason: 'Smoke: pul olingan edi', paidAmount: res.payment.totalAmount }), 200, 'edit').data;
    expect(p.status === 'PAID' && p.transactions.length === 1, 'paid with one movement', p);
    expect(p.transactions[0].createdAt === res.payment.createdAt && p.transactions[0].note?.startsWith('Tahrir:'), 'movement dated like the payment', p.transactions[0]);
    expectConsistent(p, 'unpaid → paid');
  }],
  ['edit services while WAITING → new tickets, old gone', async () => {
    const [a, b] = ctx.picks;
    const res = await checkout(ctx.reg, { picks: [a], method: 'CASH', label: 'checkout for a service change' });
    const oldTicket = res.tickets[0];
    const p = expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, { reason: 'Smoke: xizmat almashdi', items: linesOf([b]) }), 200, 'edit services').data;
    expect(lineKeys(p.items) === lineKeys(linesOf([b])) && p.totalAmount === b.service.price, 'items replaced', p.items);
    expect(p.paidAmount === Math.min(a.service.price, b.service.price), 'paid defaults to min(old paid, new total)', p);
    expect(p.queueTickets.length === 1 && p.queueTickets[0].id !== oldTicket.id && p.queueTickets[0].status === 'WAITING', 'new ticket', p.queueTickets);
    expect(p.queueTickets[0].doctorId === b.doctor.id, 'ticket for the new doctor', p.queueTickets[0]);
    expectStatus(await ctx.mgr.get(`/queues/${oldTicket.id}`), 404, 'old ticket gone');
    expectConsistent(p, 'services changed');
  }],
  ['edit after CALLED → 409 TICKETS_IN_PROGRESS', async () => {
    const [a, b] = ctx.picks;
    const res = await checkout(ctx.reg, { picks: [a], method: 'CASH', label: 'checkout to call' });
    const ticket = res.tickets[0];
    expectStatus(await ctx.mgr.post(`/queues/${ticket.id}/call`), 200, 'call');
    const conflict = expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, { reason: 'Smoke: chaqirilgan', items: linesOf([b]) }), 409, 'edit after call');
    expect(conflict.error?.code === 'TICKETS_IN_PROGRESS', 'code TICKETS_IN_PROGRESS', conflict.error);
    // money only is still fine while a ticket is called
    expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, { reason: 'Smoke: turi', method: 'TRANSFER' }), 200, 'method edit after call');
    expectStatus(await ctx.mgr.post(`/queues/${ticket.id}/cancel`, { reason: 'smoke' }), 200, 'cancel the called ticket');
    const p = expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, { reason: 'Smoke: bekordan keyin', items: linesOf([b]) }), 200, 'edit after cancel').data;
    expectConsistent(p, 'after cancelled ticket');
  }],
  ['edit refunded → 409 PAYMENT_NOT_EDITABLE reason REFUNDED', async () => {
    const res = await checkout(ctx.reg, { picks: ctx.picks.slice(0, 1), method: 'CASH', label: 'checkout to refund' });
    expectStatus(await ctx.mgr.post(`/payments/${res.payment.id}/refund`, { amount: 1000, reason: 'smoke' }), 200, 'refund');
    const conflict = expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, { reason: 'Smoke: qaytarilgan', method: 'CARD' }), 409, 'edit refunded');
    expect(conflict.error?.code === 'PAYMENT_NOT_EDITABLE' && conflict.error?.details?.reason === 'REFUNDED', 'reason REFUNDED', conflict.error);
    const contract = expectStatus(await ctx.mgr.patch(`/payments/${ctx.contractPaymentId}`, { reason: 'Smoke: shartnoma', method: 'CASH' }), 409, 'edit contract payment');
    expect(contract.error?.code === 'CONTRACT_PAYMENT_LOCKED', 'contract payment stays locked', contract.error);
  }],
  ['two PAYMENT movements: method change → MULTIPLE_MOVEMENTS, services-only ≥ paid → ok', async () => {
    const [a, b] = ctx.picks;
    const res = await checkout(ctx.reg, { picks: [a], method: 'CASH', paidAmount: Math.round(a.service.price / 2), label: 'partial checkout' });
    expectStatus(await ctx.reg.post(`/payments/${res.payment.id}/pay`, { amount: res.payment.remainingAmount, method: 'CARD' }), 200, 'top-up');
    const conflict = expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, { reason: 'Smoke: turi', method: 'TRANSFER' }), 409, 'method with two movements');
    expect(conflict.error?.code === 'PAYMENT_NOT_EDITABLE' && conflict.error?.details?.reason === 'MULTIPLE_MOVEMENTS', 'reason MULTIPLE_MOVEMENTS', conflict.error);
    const p = expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, { reason: 'Smoke: xizmat qo‘shildi', items: linesOf([a, b]) }), 200, 'services only').data;
    expect(p.totalAmount === priceOf([a, b]) && p.paidAmount === a.service.price && p.transactions.length === 2, 'movements untouched', p);
    expectConsistent(p, 'two movements');
  }],
  ['method CONTRACT needs an existing contract', async () => {
    const res = await checkout(ctx.reg, { picks: ctx.picks.slice(0, 1), method: 'CASH', paidAmount: 0, label: 'checkout to contract' });
    expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, { reason: 'Smoke: shartnoma', method: 'CONTRACT' }), 400, 'CONTRACT without contractId');
    const missing = expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, {
      reason: 'Smoke: shartnoma', method: 'CONTRACT', contractId: '00000000-0000-4000-8000-000000000000',
    }), 400, 'unknown contract');
    expect(missing.error?.code === 'CONTRACT_INACTIVE', 'code CONTRACT_INACTIVE', missing.error);
    const contractId = await contractIdForSmoke();
    const p = expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, { reason: 'Smoke: shartnoma', method: 'CONTRACT', contractId }), 200, 'to CONTRACT').data;
    expect(p.method === 'CONTRACT' && p.contract?.id === contractId, 'contract set', p);
    const back = expectStatus(await ctx.mgr.patch(`/payments/${res.payment.id}`, { reason: 'Smoke: naqd', method: 'CASH' }), 200, 'back to CASH').data;
    expect(back.contract === null, 'contract cleared', back.contract);
    // services-only edit of a CONTRACT payment: no contractId needed, the contract is kept (not re-checked)
    const services = expectStatus(await ctx.mgr.patch(`/payments/${ctx.contractCheckout.id}`, {
      reason: 'Smoke: shartnoma xizmatlari', items: linesOf(ctx.picks),
    }), 200, 'services-only edit of a CONTRACT payment').data;
    expect(services.method === 'CONTRACT' && services.contract?.id === contractId && services.items.length === 2, 'contract kept', services);
  }],
  ['edit to CONTRACT uses the checkout rule: listed contract → non-member 409 NOT_IN_CONTRACT_LIST, member 200; inactive → 400', async () => {
    const listed = await createOrgContract('SMOKE-LIST');
    ctx.member = await createPatient(ctx.reg);
    expectStatus(await ctx.mgr.post(`/organization-contracts/${listed.id}/clients`, { patientId: ctx.member.id }), 201, 'add member');
    const outsider = await checkout(ctx.reg, { picks: ctx.picks.slice(0, 1), method: 'CASH', paidAmount: 0, label: 'non-member checkout' });
    const refused = expectStatus(await ctx.mgr.patch(`/payments/${outsider.payment.id}`, { reason: 'Smoke: ro‘yxatli', method: 'CONTRACT', contractId: listed.id }), 409, 'non-member');
    expect(refused.error?.code === 'NOT_IN_CONTRACT_LIST', 'code NOT_IN_CONTRACT_LIST', refused.error);
    expect((await getPayment(outsider.payment.id)).method === 'CASH', 'refused edit changed nothing');
    const member = await checkout(ctx.reg, { picks: ctx.picks.slice(0, 1), method: 'CASH', paidAmount: 0, patientId: ctx.member.id, label: 'member checkout' });
    const p = expectStatus(await ctx.mgr.patch(`/payments/${member.payment.id}`, { reason: 'Smoke: a’zo', method: 'CONTRACT', contractId: listed.id }), 200, 'member').data;
    expect(p.method === 'CONTRACT' && p.contract?.id === listed.id, 'member payment on the listed contract', p.contract);
    const options = expectStatus(await ctx.mgr.get(`/organization-contracts/options?patientId=${ctx.member.id}`), 200, 'options').data;
    expect(options.some((o) => o.id === listed.id && o.isMember === true), 'edit modal options: member of the listed contract', options);
    const inactive = await createOrgContract('SMOKE-OFF', { isActive: false });
    const off = expectStatus(await ctx.mgr.patch(`/payments/${outsider.payment.id}`, { reason: 'Smoke: nofaol', method: 'CONTRACT', contractId: inactive.id }), 400, 'inactive contract');
    expect(off.error?.code === 'CONTRACT_INACTIVE', 'code CONTRACT_INACTIVE', off.error);
    // the saved contract is not re-checked by a services-only edit, even after the patient left its list
    const clients = expectStatus(await ctx.mgr.get(`/organization-contracts/${listed.id}/clients`), 200, 'clients').data;
    expectStatus(await ctx.mgr.delete(`/organization-contracts/${listed.id}/clients/${clients[0].id}`), 200, 'remove member');
    const kept = expectStatus(await ctx.mgr.patch(`/payments/${member.payment.id}`, { reason: 'Smoke: xizmat', items: linesOf(ctx.picks) }), 200, 'services-only after leaving the list').data;
    expect(kept.contract?.id === listed.id, 'contract kept', kept.contract);
  }],
  ['org contract paymentsCount skips soft-deleted payments; delete guard still counts them (409 CONTRACT_HAS_PAYMENTS)', async () => {
    const contract = await createOrgContract('SMOKE-CNT');
    const res = await checkout(ctx.reg, { picks: ctx.picks.slice(0, 1), method: 'CONTRACT', paidAmount: 0, contractId: contract.id, label: 'checkout to count' });
    expect((await orgContract(contract.id)).paymentsCount === 1, 'one payment counted');
    expectStatus(await ctx.mgr.delete(`/payments/${res.payment.id}`, { reason: 'Smoke: sanoq' }), 200, 'soft delete');
    const after = await orgContract(contract.id);
    expect(after.paymentsCount === 0, 'deleted payment not counted', after);
    const list = expectStatus(await ctx.mgr.get(`/organization-contracts?search=${encodeURIComponent(contract.contractNumber)}`), 200, 'list').data;
    expect(list.length === 1 && list[0].paymentsCount === 0, 'list count too', list);
    const guard = expectStatus(await ctx.mgr.delete(`/organization-contracts/${contract.id}`), 409, 'delete contract with a deleted payment');
    expect(guard.error?.code === 'CONTRACT_HAS_PAYMENTS', 'code CONTRACT_HAS_PAYMENTS', guard.error);
  }],
  ['patient whose only payment was soft-deleted → 409 PATIENT_HAS_HISTORY (the guard counts deleted payments, no FK 500)', async () => {
    const patient = await createPatient(ctx.reg);
    const res = await checkout(ctx.reg, { picks: ctx.picks.slice(0, 1), method: 'CASH', patientId: patient.id, label: 'checkout to delete' });
    expectStatus(await ctx.mgr.delete(`/payments/${res.payment.id}`, { reason: 'Smoke: bemor tarixi' }), 200, 'soft delete');
    const guard = expectStatus(await ctx.mgr.delete(`/patients/${patient.id}`), 409, 'delete patient');
    expect(guard.error?.code === 'PATIENT_HAS_HISTORY', 'code PATIENT_HAS_HISTORY', guard.error);
    expectStatus(await ctx.mgr.get(`/patients/${patient.id}`), 200, 'patient kept');
  }],
  ['two parallel PATCH → one 200, payment consistent', async () => {
    const [a, b] = ctx.picks;
    const res = await checkout(ctx.reg, { picks: [a], method: 'CASH', label: 'checkout for parallel edits' });
    const bodies = [
      { reason: 'Smoke: parallel 1', items: linesOf([b]) },
      { reason: 'Smoke: parallel 2', items: linesOf([a, b]), method: 'CARD' },
    ];
    const results = await Promise.all(bodies.map((body) => ctx.mgr.patch(`/payments/${res.payment.id}`, body)));
    const statuses = results.map((r) => r.status);
    expect(statuses.every((st) => st === 200 || st === 409) && statuses.includes(200), 'one wins, none breaks', results.map((r) => r.body));
    const p = await getPayment(res.payment.id);
    expect([lineKeys(linesOf([b])), lineKeys(linesOf([a, b]))].includes(lineKeys(p.items)), 'items = one of the requests', p.items);
    expect(p.transactions.length === 1 && p.transactions[0].amount === p.paidAmount, 'single movement', p.transactions);
    expectConsistent(p, 'parallel');
  }],
  ['parallel PATCH + DELETE → deleted, nothing half-done', async () => {
    const [a, b] = ctx.picks;
    const res = await checkout(ctx.reg, { picks: [a], method: 'CASH', label: 'checkout for edit vs delete' });
    const [edit, del] = await Promise.all([
      ctx.mgr.patch(`/payments/${res.payment.id}`, { reason: 'Smoke: tahrir', items: linesOf([a, b]) }),
      ctx.mgr.delete(`/payments/${res.payment.id}`, { reason: 'Smoke: o‘chirish' }),
    ]);
    expect(del.status === 200, 'delete passes', del.body);
    expect(edit.status === 200 || (edit.status === 409 && edit.error?.details?.reason === 'DELETED'), 'edit passes or sees DELETED', edit.body);
    expectStatus(await ctx.mgr.get(`/payments/${res.payment.id}`), 404, 'deleted');
    const waiting = expectStatus(await ctx.mgr.get(`/queues?status=WAITING&limit=100&search=${encodeURIComponent(ctx.patient.patientCode)}`), 200, 'queues').data;
    expect(!waiting.some((t) => t.paymentId === res.payment.id), 'no waiting ticket of the deleted payment', waiting);
  }],
];

/** Reads a day-close Excel back: data rows (after the header) and the "<label> jami" totals. */
const readDaySheet = async (buffer) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  const rows = [];
  const totals = {};
  ws.eachRow((row, idx) => {
    const v = row.values.slice(1);
    if (idx > 4 && typeof v[0] === 'number') rows.push({ receipt: v[1], service: v[4], method: v[6], amount: v[8] });
    else if (typeof v[0] === 'string' && v[0].endsWith(' jami')) totals[v[0]] = v[8];
  });
  return { rows, totals };
};

const task11 = [
  ['day close needs DAY_CLOSE; today starts open', async () => {
    expectStatus(await ctx.reg.get('/day-close'), 403, 'registrar day-close');
    expect(/^\d{4}-\d{2}-\d{2}$/.test(ctx.today), 'date', ctx.today);
    expect((await dayView()).closure === null, 'open');
  }],
  ['future date → 400', async () => {
    const tomorrow = shiftDay(ctx.today, 1);
    expectStatus(await ctx.mgr.post('/day-close', { date: tomorrow, items: [] }), 400, 'close tomorrow');
    expectStatus(await ctx.mgr.get('/day-close?date=2026-02-30'), 400, 'impossible date');
    expectStatus(await ctx.mgr.rawPost('/day-close/export', { date: tomorrow, items: [] }), 400, 'export tomorrow');
  }],
  ['the day lists CASH money only, per payment (owner decision 2026-11-11)', async () => {
    const [a, b] = ctx.picks;
    const half = Math.round(a.service.price / 2);
    const mixed = await checkout(ctx.reg, { picks: [a], method: 'CASH', paidAmount: half, label: 'mixed: cash part' });
    expectStatus(await ctx.reg.post(`/payments/${mixed.payment.id}/pay`, { amount: mixed.payment.remainingAmount, method: 'CARD' }), 200, 'mixed: card part');
    ctx.mixed = { id: mixed.payment.id, cash: half, card: round(a.service.price - half) };
    const single = await checkout(ctx.reg, { picks: [a, b], method: 'CASH', label: 'single method, two services' });
    ctx.single = single.payment;
    const card = await checkout(ctx.reg, { picks: [b], method: 'CARD', label: 'card only' });
    ctx.cardOnly = card.payment;
    const unselected = await checkout(ctx.reg, { picks: [b], method: 'CASH', label: 'cash, left out of the close' });
    ctx.unselected = unselected.payment;
    const unpaid = await checkout(ctx.reg, { picks: [b], method: 'CASH', paidAmount: 0, label: 'unpaid' });
    ctx.unpaid = unpaid.payment;
    const byCard = await checkout(ctx.reg, { picks: [a], method: 'CARD', label: 'card only' });

    const view = await dayView();
    expect(view.closure === null && Array.isArray(view.recent), 'open day', view.closure);
    const m = dayPayment(view, ctx.mixed.id);
    expect(m && m.dayByMethod.CASH === ctx.mixed.cash && Object.keys(m.dayByMethod).length === 1, 'mixed: only the cash part', m);
    expect(m.paymentMethod === 'CASH' && m.createdOnDay === true && m.closedAfter === false && m.items.length === 1, 'mixed row', m);
    const sgl = dayPayment(view, ctx.single.id);
    expect(sgl && sgl.dayByMethod.CASH === ctx.single.totalAmount && sgl.items.length === 2 && sgl.items.every((i) => i.departmentName && i.doctorName), 'single row', sgl);
    expect(dayPayment(view, ctx.unpaid.id)?.dayByMethod.CASH === 0, 'unpaid → { CASH: 0 }', dayPayment(view, ctx.unpaid.id));
    expect(!view.payments.some((p) => p.paymentId === ctx.deletedPaymentId), 'a deleted payment is not part of the day');
    expect(!dayPayment(view, ctx.cardOnly.id) && view.payments.every((p) => Object.keys(p.dayByMethod).join() === 'CASH'), 'card money is not listed');
    expect((await dayView('&method=CARD')).payments.length === 0, 'method filter: CARD');
    expect((await dayView('&method=CASH')).payments.length === view.payments.length, 'method filter: CASH');
    const byDep = await dayView(`&departmentId=${b.department}`);
    expect(byDep.payments.every((p) => p.items.some((i) => i.departmentId === b.department)) && byDep.payments.some((p) => p.paymentId === ctx.unpaid.id), 'department filter');
    ctx.singleItems = sgl.items;
  }],
  ['export returns xlsx (content-type)', async () => {
    ctx.lines = [
      { paymentId: ctx.mixed.id, method: 'CASH', amount: ctx.mixed.cash },
      ...ctx.singleItems.map((i) => ({ paymentId: ctx.single.id, method: 'CASH', paymentItemId: i.paymentItemId, amount: i.amount })),
      { paymentId: ctx.unpaid.id, method: 'CASH', amount: 0 },
    ];
    const res = await ctx.mgr.rawPost('/day-close/export', { date: ctx.today, items: ctx.lines });
    expect(res.status === 200, `export: HTTP ${res.status}`, res.buffer.toString().slice(0, 300));
    expect(res.headers.get('content-type')?.startsWith(XLSX), 'xlsx content-type', res.headers.get('content-type'));
    expect(res.headers.get('content-disposition')?.includes(`kun-${ctx.today}.xlsx`), 'file name', res.headers.get('content-disposition'));
    expect(res.buffer.subarray(0, 2).toString() === 'PK' && res.buffer.length > 3000, 'zip payload', res.buffer.length);
    const refused = {
      'card part of a mixed payment': { paymentId: ctx.mixed.id, method: 'CARD', amount: ctx.mixed.card },
      'card-only payment': { paymentId: ctx.cardOnly.id, method: 'CARD', amount: ctx.cardOnly.totalAmount },
      'service line of another payment': { paymentId: ctx.mixed.id, method: 'CASH', paymentItemId: ctx.singleItems[0].paymentItemId, amount: 1 },
    };
    for (const [label, line] of Object.entries(refused)) {
      const bad = await ctx.mgr.rawPost('/day-close/export', { date: ctx.today, items: [line] });
      expect(bad.status === 400, `${label} → 400`, bad.status);
    }
    expectStatus(await ctx.reg.post('/day-close', { date: ctx.today, items: ctx.lines }), 403, 'registrar close');
  }],
  ['close today: only the cash of a mixed CASH+CARD payment is confirmed', async () => {
    expectStatus(await ctx.mgr.post('/day-close', { date: ctx.today, items: [{ paymentId: ctx.mixed.id, method: 'CASH', amount: ctx.mixed.cash + 1 }] }), 400, 'over the day net');
    expectStatus(await ctx.mgr.post('/day-close', { date: ctx.today, items: [{ paymentId: ctx.mixed.id, method: 'CARD', amount: ctx.mixed.card }] }), 400, 'a card line');
    const res = expectStatus(await ctx.mgr.post('/day-close', { date: ctx.today, items: ctx.lines, note: 'Smoke: kassa' }), 201, 'close');
    const c = res.data;
    const cash = round(ctx.mixed.cash + ctx.single.totalAmount);
    expect(c.date === ctx.today && c.byMethod.CASH === cash && c.byMethod.CARD === 0 && c.byMethod.TRANSFER === 0 && c.byMethod.CONTRACT === 0, 'byMethod from the lines', c.byMethod);
    expect(c.total === cash && c.paymentsCount === 3 && c.items.length === ctx.lines.length, 'totals', c);
    expect(c.items.filter((i) => i.paymentItemId).every((i) => ctx.singleItems.some((s) => s.serviceName === i.label)), 'item labels', c.items);
    expect(c.items.find((i) => i.paymentId === ctx.mixed.id).label === "To'lov bo'yicha" && c.closedBy?.id && c.note === 'Smoke: kassa', 'payment line label / closer', c);
    const view = await dayView();
    expect(view.closure?.id === c.id && view.recent.some((r) => r.date === ctx.today), 'closure shown and in recent', view.recent.slice(0, 3));
    const audit = expectStatus(await ctx.sa.get(`/audit?module=day-close&entityId=${c.id}&limit=5`), 200, 'audit').data;
    expect(audit.some((a) => a.action === 'DAY_CLOSE'), 'DAY_CLOSE audited', audit.map((a) => a.action));
  }],
  ['second close → 409 DAY_ALREADY_CLOSED', async () => {
    const res = expectStatus(await ctx.mgr.post('/day-close', { date: ctx.today, items: ctx.lines }), 409, 'second close');
    expect(res.error?.code === 'DAY_ALREADY_CLOSED', 'code DAY_ALREADY_CLOSED', res.error);
  }],
  ['edit/delete/cancel of a closed day payment → 409 DAY_CLOSED', async () => {
    const edit = expectStatus(await ctx.mgr.patch(`/payments/${ctx.single.id}`, { reason: 'Smoke: yopilgan kun', method: 'TRANSFER' }), 409, 'edit');
    const del = expectStatus(await ctx.mgr.delete(`/payments/${ctx.mixed.id}`, { reason: 'Smoke: yopilgan kun' }), 409, 'delete');
    const cancel = expectStatus(await ctx.mgr.post(`/payments/${ctx.unpaid.id}/cancel`, { reason: 'Smoke: yopilgan kun' }), 409, 'cancel');
    for (const r of [edit, del, cancel]) expect(r.error?.code === 'DAY_CLOSED' && r.error.message.includes('yopilgan'), 'code DAY_CLOSED', r.error);
    // new money movements stay allowed (user decision 3) and are flagged closedAfter
    expectStatus(await ctx.reg.post(`/payments/${ctx.unpaid.id}/pay`, { amount: 1000, method: 'CASH' }), 200, 'top-up on a closed day');
    expect(dayPayment(await dayView(), ctx.unpaid.id).closedAfter === true, 'top-up → closedAfter');
  }],
  ['checkout after close → 201 and appears with closedAfter=true', async () => {
    const res = await checkout(ctx.reg, { picks: ctx.picks.slice(0, 1), method: 'CASH', label: 'checkout after close' });
    const view = await dayView();
    const row = dayPayment(view, res.payment.id);
    expect(row?.closedAfter === true && row.dayByMethod.CASH === res.payment.totalAmount, 'new payment closedAfter', row);
    expect(dayPayment(view, ctx.mixed.id).closedAfter === false && dayPayment(view, ctx.single.id).closedAfter === false, 'closed lines are not closedAfter');
    expect(view.closure.total === round(ctx.mixed.cash + ctx.single.totalAmount), 'closure total unchanged', view.closure);
  }],
  ['closed-day export uses the stored lines even after a refund (Excel total = closure.total)', async () => {
    const before = await dayView();
    expect(dayPayment(before, ctx.unselected.id)?.closedAfter === false, 'seen-but-unselected payment is not closedAfter', dayPayment(before, ctx.unselected.id));
    // a refund on a closed day is a new movement (allowed, D8) — it lowers the day net under the closed lines
    expectStatus(await ctx.mgr.post(`/payments/${ctx.mixed.id}/refund`, { amount: 1000, reason: 'Smoke: yopilgan kunda qaytarish' }), 200, 'refund');
    const view = await dayView();
    const c = view.closure;
    expect(dayPayment(view, ctx.mixed.id).closedAfter === true && dayPayment(view, ctx.mixed.id).dayByMethod.CASH === ctx.mixed.cash - 1000, 'refund → closedAfter, net lower', dayPayment(view, ctx.mixed.id));
    const res = await ctx.mgr.rawPost('/day-close/export', { date: ctx.today, items: [] });
    expect(res.status === 200 && res.headers.get('content-type')?.startsWith(XLSX), `closed export: HTTP ${res.status}`, res.buffer.toString().slice(0, 300));
    const sheet = await readDaySheet(res.buffer);
    expect(sheet.rows.length === c.items.length, 'one row per stored line', { rows: sheet.rows.length, items: c.items.length });
    expect(sheet.totals['Umumiy jami'] === c.total, 'Excel total = closure.total', { totals: sheet.totals, total: c.total });
    expect(sheet.totals['NAQD jami'] === c.byMethod.CASH && !sheet.totals['KARTA jami'], 'method totals = closure.byMethod', { totals: sheet.totals, byMethod: c.byMethod });
    expect(round(sheet.rows.reduce((sum, r) => sum + r.amount, 0)) === c.total, 'rows sum to the closure total', sheet.rows);
    const receipts = sheet.rows.map((r) => r.receipt);
    expect(receipts.every((r, i) => i === 0 || receipts[i - 1] <= r), 'rows in payment order', receipts);
  }],
  ['non-super-admin reopen → 403; super admin reopen → 200', async () => {
    expectStatus(await ctx.mgr.delete(`/day-close/${ctx.today}`), 403, 'manager reopen');
    const closureId = (await dayView()).closure.id;
    expectStatus(await ctx.sa.delete(`/day-close/${ctx.today}`), 200, 'super admin reopen');
    expectStatus(await ctx.sa.delete(`/day-close/${ctx.today}`), 404, 'reopen an open day');
    expect((await dayView()).closure === null, 'day open again');
    expectStatus(await ctx.mgr.patch(`/payments/${ctx.single.id}`, { reason: 'Smoke: qayta ochilgan kun', method: 'TRANSFER' }), 200, 'edit after reopen');
    const audit = expectStatus(await ctx.sa.get(`/audit?module=day-close&entityId=${closureId}&limit=5`), 200, 'audit').data;
    const row = audit.find((a) => a.action === 'DAY_REOPEN');
    expect(row?.oldValue?.items?.length === ctx.lines.length, 'DAY_REOPEN keeps the closed lines', row);
  }],
  ['parallel PATCH + POST /day-close → one wins, a closed day never changes', async () => {
    const outcomes = [];
    const later = (ms, fn) => new Promise((resolve) => setTimeout(resolve, ms)).then(fn);
    // [edit delay, close delay] in ms: simultaneous, close a bit later, edit a bit later
    for (const [editDelay, closeDelay] of [[0, 0], [0, 40], [40, 0], [0, 15]]) {
      const res = await checkout(ctx.reg, { picks: ctx.picks.slice(0, 1), method: 'CASH', label: 'race checkout' });
      const p = res.payment;
      const half = Math.round(p.totalAmount / 2);
      const [edit, close] = await Promise.all([
        later(editDelay, () => ctx.mgr.patch(`/payments/${p.id}`, { reason: 'Smoke: poyga', paidAmount: half })),
        later(closeDelay, () => ctx.mgr.post('/day-close', { date: ctx.today, items: [{ paymentId: p.id, method: 'CASH', amount: p.totalAmount }] })),
      ]);
      const after = await getPayment(p.id);
      if (close.status === 201) {
        expect(edit.status === 409 && edit.error?.code === 'DAY_CLOSED', 'close won → edit refused', edit.body);
        expect(after.paidAmount === p.totalAmount && close.data.byMethod.CASH === p.totalAmount, 'closed payment unchanged', { after, closure: close.data });
        expectStatus(await ctx.sa.delete(`/day-close/${ctx.today}`), 200, 'reopen after race');
        outcomes.push('close');
      } else {
        expect(edit.status === 200 && close.status === 400, 'edit won → close sees the new amount and refuses the stale line', { edit: edit.status, close: close.body });
        expect(after.paidAmount === half && (await dayView()).closure === null, 'edited, day open', after);
        outcomes.push('edit');
      }
    }
    console.log(`      race winners: ${outcomes.join(', ')}`);
    await reopenToday();
  }],
];

await runScenarios('Stream A — cash: TRANSFER, delete, edit, day close', [...task9, ...task10, ...task11], ctx);
