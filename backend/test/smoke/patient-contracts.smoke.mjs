// API smoke test for patient contracts — needs a running backend with the demo seed:
//   node test/smoke/patient-contracts.smoke.mjs
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { allServices, client, createPatient, expect, expectOk, expectStatus, pickServices, registrar, runScenarios, superAdmin } from './lib.mjs';

const ctx = {};
const round = (n) => Math.round(n * 100) / 100;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date());
const shiftDay = (n) => {
  const d = new Date(`${today()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const url = (suffix = '') => `/patient-contracts/${ctx.contract.id}${suffix}`;
const item = (serviceId) => ctx.contract.items.find((i) => i.serviceId === serviceId);
const useBody = (lines, key = crypto.randomUUID()) => ({ idempotencyKey: key, items: lines });

const crud = [
  ['login + fixtures', async () => {
    ctx.reg = await registrar(); // STAFF + Registrator preset
    ctx.admin = await superAdmin();
    ctx.anon = client(null);
    ctx.patient = await createPatient(ctx.reg);
    [ctx.a, ctx.b] = await pickServices(ctx.reg, 2);
    // corporate payer: an organization contract without a client list (demo seed)
    ctx.payer = expectStatus(await ctx.reg.get('/organization-contracts/options'), 200, 'payer options').data.find((o) => o.clientsCount === 0);
    expect(ctx.payer, 'an open organization contract');
    ctx.priceA = Math.min(33333.33, round(ctx.a.service.price - 0.01)); // fractional on purpose (Review Focus 4)
  }],
  ['create a DRAFT with a discounted line and a default doctor', async () => {
    const res = expectStatus(await ctx.reg.post('/patient-contracts', {
      patientId: ctx.patient.id,
      diagnosis: 'Surunkali gipertoniya. Reabilitatsiya kursi. Диагноз: гипертония II ст.',
      items: [
        { serviceId: ctx.a.service.id, quantity: 3, price: ctx.priceA },
        { serviceId: ctx.b.service.id, quantity: 1, doctorId: ctx.b.doctor.id },
      ],
      paymentTerms: '50% oldindan, qolgani kurs davomida',
      payerContractId: ctx.payer.id,
    }), 201, 'create');
    ctx.contract = res.data;
    expect(res.data.payerContract?.id === ctx.payer.id && res.data.payerContract.contractNumber === ctx.payer.contractNumber, 'payer = chosen organization contract', res.data.payerContract);
    expect(/^IS-\d{4}\/\d{4,}$/.test(res.data.contractNumber), 'contract number format', res.data.contractNumber);
    expect(res.data.status === 'DRAFT' && res.data.payment === null, 'draft without payment', res.data.status);
    expect(res.data.totalAmount === round(3 * ctx.priceA + ctx.b.service.price), 'total', res.data.totalAmount);
    expect(item(ctx.b.service.id).doctor?.id === ctx.b.doctor.id, 'default doctor kept', item(ctx.b.service.id));
    expect(item(ctx.a.service.id).catalogPrice === ctx.a.service.price, 'catalogue price snapshot', item(ctx.a.service.id));
    expect(res.data.verificationToken.length >= 40, 'verification token assigned');
  }],
  ['reject a price above the catalogue', async () => {
    expectStatus(await ctx.reg.post('/patient-contracts', {
      patientId: ctx.patient.id, diagnosis: 'x', items: [{ serviceId: ctx.a.service.id, quantity: 1, price: ctx.a.service.price + 1 }],
    }), 400, 'price above catalogue');
  }],
  ['reject a duplicated service', async () => {
    expectStatus(await ctx.reg.post('/patient-contracts', {
      patientId: ctx.patient.id, diagnosis: 'x',
      items: [{ serviceId: ctx.a.service.id, quantity: 1 }, { serviceId: ctx.a.service.id, quantity: 2 }],
    }), 400, 'duplicate service');
  }],
  ['reject validUntil in the past', async () => {
    expectStatus(await ctx.reg.post('/patient-contracts', {
      patientId: ctx.patient.id, diagnosis: 'x', validUntil: shiftDay(-1), items: [{ serviceId: ctx.a.service.id, quantity: 1 }],
    }), 400, 'past validUntil');
  }],
  ['edit the draft: quantity, diagnosis, validUntil = today', async () => {
    const res = expectStatus(await ctx.reg.patch(url(), {
      diagnosis: 'Surunkali gipertoniya (yangilangan). Диагноз уточнён.',
      validUntil: today(),
      items: [
        { serviceId: ctx.a.service.id, quantity: 2, price: ctx.priceA },
        { serviceId: ctx.b.service.id, quantity: 1, doctorId: ctx.b.doctor.id },
      ],
    }), 200, 'patch');
    ctx.contract = res.data;
    expect(item(ctx.a.service.id).quantity === 2, 'quantity updated', item(ctx.a.service.id));
    expect(res.data.totalAmount === round(2 * ctx.priceA + ctx.b.service.price), 'total recomputed', res.data.totalAmount);
    expect(res.data.validUntil === today(), 'validUntil = today accepted', res.data.validUntil);
  }],
  ['list filters by status and search', async () => {
    const res = expectStatus(await ctx.reg.get(`/patient-contracts?status=DRAFT&search=${encodeURIComponent(ctx.contract.contractNumber)}`), 200, 'list');
    const row = res.data.find((c) => c.id === ctx.contract.id);
    expect(row && row.usedUnits === 0 && row.totalUnits === 3 && row.patient.id === ctx.patient.id, 'row with units', row);
    expect(!('diagnosis' in row) && !('verificationToken' in row), 'list rows are light', Object.keys(row));
  }],
  ['summary of a draft', async () => {
    const res = expectStatus(await ctx.reg.get(url()), 200, 'get');
    const s = res.data.summary;
    expect(s.availableToUse === 0 && s.consumed === 0 && s.refundable === 0 && s.remaining === res.data.totalAmount, 'draft summary', s);
  }],
];

const billing = [
  ['pay is refused before activation', async () => {
    const res = expectStatus(await ctx.reg.post(url('/pay'), { amount: 1000, method: 'CASH' }), 409, 'pay draft');
    expect(res.error.code === 'CONTRACT_INVALID_STATUS', 'code', res.error);
  }],
  ['snapshot today revenue', async () => {
    ctx.revenueBefore = expectStatus(await ctx.admin.get('/reports/dashboard'), 200, 'dashboard').data.today.revenue.total;
  }],
  ['activate with a first payment that covers one A unit', async () => {
    const res = expectStatus(await ctx.reg.post(url('/activate'), { initialPayment: { amount: ctx.priceA, method: 'CASH' } }), 200, 'activate');
    ctx.contract = res.data;
    expect(res.data.status === 'ACTIVE' && res.data.activatedAt, 'active', res.data.status);
    expect(res.data.paidAmount === ctx.priceA && res.data.paymentStatus === 'PARTIAL', 'partial', res.data);
    expect(res.data.payment.method === 'CONTRACT' && res.data.payment.totalAmount === res.data.totalAmount, 'contract payment', res.data.payment);
    expect(res.data.payment.contractId === ctx.payer.id, 'payment carries the payer contract', res.data.payment.contractId);
    expect(res.data.payment.items.length === 2 && res.data.payment.patientContract?.id === res.data.id, 'payment mirrors the contract', res.data.payment);
  }],
  ['activating twice → 409', async () => {
    const res = expectStatus(await ctx.reg.post(url('/activate'), {}), 409, 'activate twice');
    expect(res.error.code === 'CONTRACT_INVALID_STATUS', 'code', res.error);
  }],
  ['editing an active contract → 409', async () => {
    expectStatus(await ctx.reg.patch(url(), { diagnosis: 'late edit' }), 409, 'edit active');
  }],
  ['/payments endpoints refuse a contract payment', async () => {
    const res = expectStatus(await ctx.reg.post(`/payments/${ctx.contract.payment.id}/pay`, { amount: 1000, method: 'CASH' }), 409, 'direct pay');
    expect(res.error.code === 'CONTRACT_PAYMENT_LOCKED', 'code', res.error);
  }],
  ['paying more than the remaining balance → 400', async () => {
    expectStatus(await ctx.reg.post(url('/pay'), { amount: ctx.contract.summary.remaining + 1, method: 'CARD' }), 400, 'overpay');
  }],
  ['registrar cannot refund', async () => {
    expectStatus(await ctx.reg.post(url('/refund'), { method: 'CASH', reason: 'smoke' }), 403, 'registrar refund');
  }],
  ['refund of an ACTIVE contract → 409', async () => {
    const res = expectStatus(await ctx.admin.post(url('/refund'), { method: 'CASH', reason: 'smoke' }), 409, 'refund active');
    expect(res.error.code === 'CONTRACT_INVALID_STATUS', 'code', res.error);
  }],
];

const usage = [
  ['use one A unit → one ticket on the contract payment, no new payment', async () => {
    ctx.keyA = crypto.randomUUID();
    const res = expectStatus(await ctx.reg.post(url('/use'), useBody([{ contractItemId: item(ctx.a.service.id).id, doctorId: ctx.a.doctor.id }], ctx.keyA)), 201, 'use A');
    ctx.ticketA1 = res.data.tickets[0];
    ctx.contract = res.data.contract;
    expect(res.data.tickets.length === 1 && ctx.ticketA1.paymentId === ctx.contract.payment.id, 'ticket on the contract payment', res.data.tickets);
    expect(item(ctx.a.service.id).usedQuantity === 1, 'A used once', item(ctx.a.service.id));
    expect(ctx.contract.payment.transactions.length === 1, 'no new money movement', ctx.contract.payment.transactions);
  }],
  ['the same idempotencyKey returns the same ticket and consumes nothing', async () => {
    const res = expectStatus(await ctx.reg.post(url('/use'), useBody([{ contractItemId: item(ctx.a.service.id).id, doctorId: ctx.a.doctor.id }], ctx.keyA)), 201, 'retry');
    expect(res.data.tickets[0].id === ctx.ticketA1.id, 'same ticket', res.data.tickets);
    expect(res.data.contract.items.find((i) => i.serviceId === ctx.a.service.id).usedQuantity === 1, 'still used once');
  }],
  ['B is not covered by the prepayment → 409 with the shortfall', async () => {
    const res = expectStatus(await ctx.reg.post(url('/use'), useBody([{ contractItemId: item(ctx.b.service.id).id, doctorId: ctx.b.doctor.id }])), 409, 'not covered');
    expect(res.error.code === 'INSUFFICIENT_PREPAYMENT' && res.error.details?.shortfall === ctx.b.service.price, 'shortfall', res.error);
  }],
  ['cancelling the ticket gives the unit back', async () => {
    expectOk(await ctx.reg.post(`/queues/${ctx.ticketA1.id}/cancel`, { reason: 'smoke' }), 'cancel ticket');
    ctx.contract = expectStatus(await ctx.reg.get(url()), 200, 'get').data;
    expect(item(ctx.a.service.id).usedQuantity === 0, 'A back to 0', item(ctx.a.service.id));
  }],
  ['price change in the catalogue does not touch the contract', async () => {
    const original = ctx.a.service.price;
    expectOk(await ctx.admin.patch(`/services/${ctx.a.service.id}`, { price: original + 5000 }), 'raise price');
    try {
      const c = expectStatus(await ctx.reg.get(url()), 200, 'get').data;
      const line = c.items.find((i) => i.serviceId === ctx.a.service.id);
      expect(line.price === ctx.priceA && line.catalogPrice === original && c.totalAmount === ctx.contract.totalAmount, 'snapshot kept', line);
    } finally {
      expectOk(await ctx.admin.patch(`/services/${ctx.a.service.id}`, { price: original }), 'restore price');
    }
  }],
  ['pay the rest → PAID', async () => {
    const res = expectStatus(await ctx.reg.post(url('/pay'), { amount: ctx.contract.summary.remaining, method: 'CARD' }), 200, 'pay rest');
    ctx.contract = res.data;
    expect(res.data.paymentStatus === 'PAID' && res.data.paidAmount === res.data.totalAmount, 'paid', res.data);
  }],
  ['unavailable doctor is refused (400)', async () => {
    expectOk(await ctx.admin.patch(`/doctors/${ctx.b.doctor.id}`, { isAvailable: false }), 'doctor off');
    try {
      expectStatus(await ctx.reg.post(url('/use'), useBody([{ contractItemId: item(ctx.b.service.id).id, doctorId: ctx.b.doctor.id }])), 400, 'unavailable doctor');
    } finally {
      expectOk(await ctx.admin.patch(`/doctors/${ctx.b.doctor.id}`, { isAvailable: true }), 'doctor on');
    }
  }],
  ['two parallel requests with the same key on the last B unit → both get the same ticket', async () => {
    const key = crypto.randomUUID();
    const line = [{ contractItemId: item(ctx.b.service.id).id, doctorId: ctx.b.doctor.id }];
    const [r1, r2] = await Promise.all([ctx.reg.post(url('/use'), useBody(line, key)), ctx.reg.post(url('/use'), useBody(line, key))]);
    expect(r1.status === 201 && r2.status === 201, 'both succeed', [r1.status, r1.error?.code, r2.status, r2.error?.code]);
    expect(r1.data.tickets[0].id === r2.data.tickets[0].id, 'same ticket', [r1.data.tickets, r2.data.tickets]);
    expectOk(await ctx.reg.post(`/queues/${r1.data.tickets[0].id}/cancel`, { reason: 'smoke' }), 'cancel ticket');
    ctx.contract = expectStatus(await ctx.reg.get(url()), 200, 'get').data;
    expect(item(ctx.b.service.id).usedQuantity === 0, 'B back to 0', item(ctx.b.service.id));
  }],
  ['20 parallel requests for the last B unit → exactly one ticket', async () => {
    const line = [{ contractItemId: item(ctx.b.service.id).id, doctorId: ctx.b.doctor.id }];
    const results = await Promise.all(Array.from({ length: 20 }, () => ctx.reg.post(url('/use'), useBody(line))));
    const ok = results.filter((r) => r.status === 201);
    const exhausted = results.filter((r) => r.status === 409 && r.error?.code === 'QUANTITY_EXHAUSTED');
    expect(ok.length === 1 && exhausted.length === 19, 'one winner', results.map((r) => `${r.status}:${r.error?.code ?? ''}`));
    ctx.ticketB = ok[0].data.tickets[0];
    ctx.contract = expectStatus(await ctx.reg.get(url()), 200, 'get').data;
    expect(item(ctx.b.service.id).usedQuantity === 1, 'B used exactly once', item(ctx.b.service.id));
  }],
  ['using every remaining unit of a fully paid contract completes it', async () => {
    for (let n = 1; n <= 2; n += 1) {
      const res = expectStatus(await ctx.reg.post(url('/use'), useBody([{ contractItemId: item(ctx.a.service.id).id, doctorId: ctx.a.doctor.id }])), 201, `use A #${n}`);
      ctx.contract = res.data.contract;
      ctx.lastTicketA = res.data.tickets[0];
    }
    expect(ctx.contract.status === 'COMPLETED' && ctx.contract.completedAt, 'completed', ctx.contract.status);
  }],
  ['a completed contract refuses usage', async () => {
    const res = expectStatus(await ctx.reg.post(url('/use'), useBody([{ contractItemId: item(ctx.a.service.id).id, doctorId: ctx.a.doctor.id }])), 409, 'use completed');
    expect(res.error.code === 'CONTRACT_NOT_ACTIVE', 'code', res.error);
  }],
  ['cancelling a ticket re-opens the contract', async () => {
    expectOk(await ctx.reg.post(`/queues/${ctx.lastTicketA.id}/cancel`, { reason: 'smoke' }), 'cancel ticket');
    ctx.contract = expectStatus(await ctx.reg.get(url()), 200, 'get').data;
    expect(ctx.contract.status === 'ACTIVE' && item(ctx.a.service.id).usedQuantity === 1, 'reopened', ctx.contract.status);
  }],
  ['admin cannot cancel while a visit is in progress (409)', async () => {
    // a visit left IN_PROGRESS by another smoke run would block `start`
    const busy = expectStatus(await ctx.admin.get(`/queues?doctorId=${ctx.b.doctor.id}&status=IN_PROGRESS&limit=10`), 200, 'busy').data;
    for (const t of busy) expectStatus(await ctx.admin.post(`/queues/${t.id}/complete`, {}), 200, 'complete leftover');
    for (const step of ['call', 'start']) expectOk(await ctx.admin.post(`/queues/${ctx.ticketB.id}/${step}`, {}), step);
    const res = expectStatus(await ctx.admin.post(url('/cancel'), { reason: 'x' }), 409, 'cancel during visit');
    expect(res.error.code === 'CONTRACT_VISIT_IN_PROGRESS', 'code', res.error);
  }],
  ['B is served: complete the visit', async () => {
    expectOk(await ctx.admin.post(`/queues/${ctx.ticketB.id}/complete`, {}), 'complete');
  }],
  ['registrar cannot cancel an ACTIVE contract', async () => {
    expectStatus(await ctx.reg.post(url('/cancel'), { reason: 'x' }), 403, 'registrar cancel');
  }],
  ['admin cancels: waiting tickets cancelled, bill shrinks to the used value', async () => {
    const res = expectStatus(await ctx.admin.post(url('/cancel'), { reason: 'Bemor davolanishni to‘xtatdi' }), 200, 'cancel');
    ctx.contract = res.data;
    expect(res.data.status === 'CANCELLED' && res.data.cancelReason, 'cancelled', res.data.status);
    expect(item(ctx.a.service.id).usedQuantity === 0 && item(ctx.b.service.id).usedQuantity === 1, 'only the served unit stays used', res.data.items);
    expect(res.data.payment.totalAmount === ctx.b.service.price, 'billable = used value', res.data.payment.totalAmount);
    expect(res.data.summary.refundable === round(res.data.summary.netPaid - ctx.b.service.price), 'refundable', res.data.summary);
    expect(res.data.tickets.filter((t) => t.status !== 'CANCELLED' && t.status !== 'COMPLETED').length === 0, 'no open tickets', res.data.tickets);
  }],
  ['refund above the refundable amount → 400', async () => {
    expectStatus(await ctx.admin.post(url('/refund'), { amount: ctx.contract.summary.refundable + 1, method: 'CASH', reason: 'smoke' }), 400, 'over refund');
  }],
  ['admin refunds the unused prepayment', async () => {
    const res = expectStatus(await ctx.admin.post(url('/refund'), { method: 'CASH', reason: 'Ishlatilmagan xizmatlar' }), 200, 'refund');
    ctx.contract = res.data;
    expect(res.data.paidAmount === ctx.b.service.price && res.data.summary.refundable === 0, 'net paid = used value', res.data);
  }],
  ['a cancelled contract refuses usage', async () => {
    const res = expectStatus(await ctx.reg.post(url('/use'), useBody([{ contractItemId: item(ctx.a.service.id).id, doctorId: ctx.a.doctor.id }])), 409, 'use cancelled');
    expect(res.error.code === 'CONTRACT_NOT_ACTIVE', 'code', res.error);
  }],
  ['today revenue moved by exactly the net contract money', async () => {
    const after = expectStatus(await ctx.admin.get('/reports/dashboard'), 200, 'dashboard').data.today.revenue.total;
    expect(round(after - ctx.revenueBefore) === ctx.contract.paidAmount, 'revenue delta', { before: ctx.revenueBefore, after, net: ctx.contract.paidAmount });
  }],
];

const LONG_DIAGNOSIS = `${'Bemorda surunkali kasallik kuzatiladi, kompleks reabilitatsiya tavsiya etiladi. '.repeat(45)}Диагноз: хроническая гипертония II ст.`;
const savePdf = (buffer) => {
  const file = join(tmpdir(), `contract-${process.pid}-${Math.random().toString(36).slice(2)}.pdf`);
  writeFileSync(file, buffer);
  return file;
};
const pdfPages = (file) => Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [file]).toString())[1]);
const pdfText = (file, page) =>
  execFileSync('pdftotext', [...(page ? ['-f', String(page), '-l', String(page)] : []), file, '-']).toString().replace(/\s+/g, ' ');
// poppler splits the last glyph of a rotated watermark into its own word ("QORALAM A"), so compare without whitespace
const hasWatermark = (file, label) => pdfText(file).replace(/\s/g, '').includes(label.replace(/\s/g, '')) || execFileSync('pdftotext', ['-raw', file, '-']).toString().replace(/\s/g, '').includes(label.replace(/\s/g, ''));
// the RGBA QR PNG is stored as an image plus a soft mask (smask); count real images only
const pdfImages = (file) => execFileSync('pdfimages', ['-list', file]).toString().trim().split('\n').slice(2).filter((l) => /^\s*\d+\s+\d+\s+image\s/.test(l)).length;

const documents = [
  ['a long DRAFT renders as a PDF', async () => {
    const services = await allServices(ctx.reg);
    const res = expectStatus(await ctx.reg.post('/patient-contracts', {
      patientId: ctx.patient.id,
      diagnosis: LONG_DIAGNOSIS,
      items: services.map((s) => ({ serviceId: s.id, quantity: 2 })),
    }), 201, 'long draft');
    ctx.draft = res.data;
    const pdf = await ctx.reg.raw(`/patient-contracts/${ctx.draft.id}/pdf`);
    expect(pdf.status === 200 && pdf.headers.get('content-type')?.startsWith('application/pdf'), 'pdf response', pdf.status);
    expect(pdf.buffer.subarray(0, 5).toString() === '%PDF-', 'pdf magic bytes');
    expect((pdf.headers.get('content-disposition') ?? '').includes(`shartnoma-${ctx.draft.contractNumber.replace('/', '-')}.pdf`), 'file name', pdf.headers.get('content-disposition'));
    ctx.draftPdf = savePdf(pdf.buffer);
  }],
  ['multi-page PDF: footer on every page, no blank page, Uzbek and Cyrillic text intact', async () => {
    const pages = pdfPages(ctx.draftPdf);
    expect(pages >= 2, 'at least two pages', pages);
    for (let p = 1; p <= pages; p += 1) {
      const text = pdfText(ctx.draftPdf, p);
      expect(text.includes(`${ctx.draft.contractNumber} · ${p}/${pages}`), `footer on page ${p}`, text.slice(-160));
      expect(text.replace(/\s/g, '').length > 80, `page ${p} has content`, text);
    }
    const all = pdfText(ctx.draftPdf);
    expect(hasWatermark(ctx.draftPdf, 'QORALAMA'), 'draft watermark');
    expect(all.includes('Диагноз') && all.includes('O‘tkir') && all.includes('SHARTNOMA №'), 'unicode text kept');
  }],
  ['the cancelled contract PDF carries the QR code (one image more than a draft) and its watermark', async () => {
    const pdf = await ctx.reg.raw(url('/pdf'));
    expect(pdf.status === 200, 'pdf', pdf.status);
    const file = savePdf(pdf.buffer);
    expect(pdfImages(file) === pdfImages(ctx.draftPdf) + 1, 'exactly one extra image (QR)', { draft: pdfImages(ctx.draftPdf), final: pdfImages(file) });
    expect(hasWatermark(file, 'BEKOR QILINGAN'), 'cancelled watermark');
  }],
];

const verification = [
  ['verify: draft, unknown and malformed tokens → 404 without login', async () => {
    expectStatus(await ctx.anon.get(`/contracts/verify/${ctx.draft.verificationToken}`), 404, 'draft token');
    expectStatus(await ctx.anon.get(`/contracts/verify/${'A'.repeat(43)}`), 404, 'unknown token');
    expectStatus(await ctx.anon.get(`/contracts/verify/${encodeURIComponent("x' OR 1=1 --")}`), 404, 'malformed token');
  }],
  ['verify: a real contract shows only public fields', async () => {
    const res = expectStatus(await ctx.anon.get(`/contracts/verify/${ctx.contract.verificationToken}`), 200, 'verify');
    expect(res.data.contractNumber === ctx.contract.contractNumber && res.data.status === 'CANCELLED', 'number + status', res.data);
    expect(res.data.patientInitials === `O. ${ctx.patient.lastName[0]}.`, 'initials only', res.data.patientInitials);
    expect(typeof res.data.issuedAt === 'string' && res.data.clinic?.name, 'issue date + clinic', res.data);
    const body = JSON.stringify(res.data);
    for (const secret of ['diagnosis', 'totalAmount', 'paidAmount', ctx.patient.phone, ctx.patient.lastName, 'gipertoniya']) {
      expect(!body.includes(secret), `does not leak ${secret}`);
    }
  }],
];

await runScenarios('Patient contracts', [...crud, ...billing, ...usage, ...documents, ...verification], ctx);
