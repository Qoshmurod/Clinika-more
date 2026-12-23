// Lab results: the laborant's "waiting for a result" list, upload rules, list / download / delete, the department flag,
// the bot search setting and the bot status — needs the demo seed (the bot itself is off without TELEGRAM_BOT_TOKEN):
//   node test/smoke/lab-results.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { exeFile, formData, MIME, pdfFile } from './fixtures.mjs';
import { asUser, createPatient, expect, expectOk, expectStatus, registrar, runScenarios, superAdmin } from './lib.mjs';

const ctx = {};

const upload = (api, fields, file = { name: 'natija.pdf', type: MIME.pdf, data: pdfFile('Qon tahlili') }) =>
  api.upload('/lab-results', formData(fields, { file }));

/** A paid visit of `doctor` for `service`, called and started by the doctor (IN_PROGRESS). */
const startedVisit = async (doctorApi, service, doctor) => {
  const res = expectStatus(
    await ctx.reg.post('/registrations', {
      idempotencyKey: crypto.randomUUID(),
      patientId: ctx.patient.id,
      items: [{ serviceId: service.id, doctorId: doctor.id }],
      method: 'CASH',
      paidAmount: service.price,
    }),
    201,
    'checkout',
  ).data;
  const ticket = res.tickets[0];
  // a leftover IN_PROGRESS visit of an interrupted run would block `start`
  const busy = expectStatus(await ctx.sa.get(`/queues?doctorId=${doctor.id}&status=IN_PROGRESS&limit=10`), 200, 'busy').data;
  for (const t of busy) expectStatus(await ctx.sa.post(`/queues/${t.id}/complete`, {}), 200, 'complete leftover');
  expectStatus(await doctorApi.post(`/queues/${ticket.id}/call`), 200, 'call');
  expectStatus(await doctorApi.post(`/queues/${ticket.id}/start`), 200, 'start');
  return { ticket, paymentId: res.payment?.id ?? res.paymentId };
};

const manageRight = async (enabled) => expectOk(await ctx.sa.put(`/permissions/users/${ctx.labDoctor.userId ?? ctx.labDoctor.user.id}`, { permission: 'LAB_RESULTS_MANAGE', enabled }), 'LAB_RESULTS_MANAGE');

/** Runs `fn` with "results only after the visit is paid" off, then turns the setting back on. */
const withoutPaymentRule = async (fn) => {
  expectOk(await ctx.sa.patch('/settings', { resultsRequirePayment: false }), 'payment rule off');
  try {
    return await fn();
  } finally {
    expectOk(await ctx.sa.patch('/settings', { resultsRequirePayment: true }), 'payment rule back on');
  }
};

const scenarios = [
  ['set-up: laborant, another doctor, a patient', async () => {
    ctx.sa = await superAdmin();
    ctx.reg = await registrar();
    ctx.lab = await asUser('doctor04');
    ctx.other = await asUser('doctor03');
    const doctors = expectStatus(await ctx.sa.get('/doctors?limit=100'), 200, 'doctors').data;
    ctx.labDoctor = doctors.find((d) => d.services?.some((s) => s.code === 'LAB-001'));
    ctx.otherDoctor = doctors.find((d) => d.services?.some((s) => s.code === 'NEV-001'));
    expect(ctx.labDoctor && ctx.otherDoctor, 'seeded laborant (LAB-001) and neurologist (NEV-001)');
    ctx.labService = ctx.labDoctor.services.find((s) => s.code === 'LAB-001');
    ctx.nevService = ctx.otherDoctor.services.find((s) => s.code === 'NEV-001');
    ctx.patient = await createPatient(ctx.reg);
    // The demo laborant may manage results; the rules below are those of a doctor without that right
    await manageRight(false);
  }],

  ['a started lab visit shows in the laborant\'s pending list (not in another doctor\'s)', async () => {
    const pending0 = expectStatus(await ctx.lab.get('/lab-results/pending'), 200, 'pending').data;
    expect(pending0.enabled === true, 'laborant: pending list enabled', pending0);
    ctx.visit = await startedVisit(ctx.lab, ctx.labService, ctx.labDoctor);
    const pending = expectStatus(await ctx.lab.get('/lab-results/pending'), 200, 'pending').data;
    const row = pending.items.find((i) => i.ticketId === ctx.visit.ticket.id);
    expect(row && row.patient.id === ctx.patient.id && row.services.includes(ctx.labService.name), 'visit is pending with its services', row);
    const other = expectStatus(await ctx.other.get('/lab-results/pending'), 200, 'other pending').data;
    expect(other.enabled === false && other.items.length === 0, 'a neurologist has no pending list', other);
    expectStatus(await ctx.reg.get('/lab-results/pending'), 403, 'pending is for doctors');
  }],

  ['upload rules: own visit only, file type checked, patient must match', async () => {
    expectStatus(await upload(ctx.other, { patientId: ctx.patient.id, queueTicketId: ctx.visit.ticket.id }), 403, 'another doctor → 403');
    const unlinked = expectStatus(await upload(ctx.lab, { patientId: ctx.patient.id }), 400, 'results need a paid visit (default setting) → 400');
    expect(unlinked.error?.code === 'RESULT_NEEDS_VISIT', 'code RESULT_NEEDS_VISIT', unlinked.error);
    await withoutPaymentRule(async () => {
      expectStatus(await upload(ctx.lab, { patientId: ctx.patient.id }), 403, 'rule off: doctor without a visit → 403');
    });
    expectStatus(await upload(ctx.reg, { patientId: ctx.patient.id }), 403, 'registrar (no LAB_RESULTS_MANAGE) → 403');
    expectStatus(
      await upload(ctx.lab, { patientId: ctx.patient.id, queueTicketId: ctx.visit.ticket.id }, { name: 'natija.pdf', type: 'application/pdf', data: exeFile() }),
      400,
      'an .exe named .pdf → 400',
    );
    const stranger = await createPatient(ctx.reg);
    expectStatus(await upload(ctx.lab, { patientId: stranger.id, queueTicketId: ctx.visit.ticket.id }), 400, "another patient's visit → 400");
    expectStatus(await ctx.lab.upload('/lab-results', formData({ patientId: ctx.patient.id, queueTicketId: ctx.visit.ticket.id })), 400, 'no file → 400');
  }],

  ['the laborant uploads to the own visit; the title defaults to the service; it leaves the pending list', async () => {
    const res = expectStatus(await upload(ctx.lab, { patientId: ctx.patient.id, queueTicketId: ctx.visit.ticket.id, note: 'Gemoglobin past' }), 201, 'upload');
    ctx.result = res.data;
    expect(ctx.result.title === ctx.labService.name, 'title = service name', ctx.result);
    expect(ctx.result.ticketNumber === ctx.visit.ticket.ticketNumber && ctx.result.note === 'Gemoglobin past', 'ticket number and note', ctx.result);
    expect(ctx.result.fileMime === 'application/pdf' && ctx.result.delivery.sent === 0, 'mime and delivery counts', ctx.result);
    const pending = expectStatus(await ctx.lab.get('/lab-results/pending'), 200, 'pending').data;
    expect(!pending.items.some((i) => i.ticketId === ctx.visit.ticket.id), 'no longer pending', pending.items.length);
  }],

  ['staff with LAB_RESULTS_MANAGE upload without a visit; the title can be given', async () => {
    const send = () =>
      upload(ctx.sa, { patientId: ctx.patient.id, title: 'Tashqi laboratoriya: TTG' }, { name: 'ttg.png', type: 'image/png', data: Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex') });
    expect(expectStatus(await send(), 400, 'default setting').error?.code === 'RESULT_NEEDS_VISIT', 'a visit is needed by default');
    const res = await withoutPaymentRule(async () => expectStatus(await send(), 201, 'upload without a visit'));
    ctx.external = res.data;
    expect(ctx.external.queueTicketId === null && ctx.external.title === 'Tashqi laboratoriya: TTG', 'external result', ctx.external);
    expectOk(await ctx.sa.patch('/settings', { resultsRequirePayment: true }), 'payment rule on');
  }],

  ['list: newest first, no bytes, not linked to the bot; registrar cannot read results', async () => {
    const list = expectStatus(await ctx.sa.get(`/lab-results?patientId=${ctx.patient.id}`), 200, 'list').data;
    expect(list.items.length === 2 && list.items[0].id === ctx.external.id && list.items[1].id === ctx.result.id, 'two results, newest first', list.items);
    expect(list.telegramLinked === false && !('fileData' in list.items[0]), 'not linked, no file bytes', list);
    expectOk(await ctx.lab.get(`/lab-results?patientId=${ctx.patient.id}`), 'a doctor reads results');
    expectStatus(await ctx.reg.get(`/lab-results?patientId=${ctx.patient.id}`), 403, 'registrar → 403');
    expectStatus(await ctx.sa.get('/lab-results?patientId=not-a-uuid'), 400, 'bad patient id → 400');
  }],

  ['download: the original keeps its bytes, the default copy carries the verification QR', async () => {
    const res = await ctx.sa.raw(`/lab-results/${ctx.result.id}/file`);
    expectStatus(res, 200, 'download');
    const uploaded = pdfFile('Qon tahlili');
    expect(res.buffer.subarray(0, 4).toString() === '%PDF' && !res.buffer.equals(uploaded), 'stamped copy');
    const original = await ctx.sa.raw(`/lab-results/${ctx.result.id}/file?original=true`);
    expectStatus(original, 200, 'original');
    expect(original.buffer.equals(uploaded), 'original: same bytes');
    expectStatus(await ctx.lab.raw(`/lab-results/${ctx.result.id}/file?original=true`), 403, 'original needs LAB_RESULTS_MANAGE');
    expect(String(res.headers.get('content-disposition')).startsWith('attachment'), 'attachment', res.headers.get('content-disposition'));
    expect(res.headers.get('x-content-type-options') === 'nosniff', 'nosniff');
  }],

  ['receipt of a lab visit has no bot QR while the bot is off; bot status says off', async () => {
    const receipt = expectStatus(await ctx.sa.get(`/payments/${ctx.visit.paymentId}/receipt`), 200, 'receipt').data;
    expect(receipt.telegramQr === null && receipt.telegramBotUrl === null, 'no QR without the bot', receipt);
    expectOk(await ctx.sa.raw(`/payments/${ctx.visit.paymentId}/receipt/pdf`), 'receipt PDF still renders');
    const status = expectStatus(await ctx.sa.get('/telegram-bot/status'), 200, 'status').data;
    expect(status.enabled === false && status.running === false, 'bot off', status);
    expectStatus(await ctx.reg.get('/telegram-bot/status'), 403, 'status is super admin only');
  }],

  ['delete: another doctor 403, the uploader 200; LAB_RESULTS_MANAGE deletes any', async () => {
    expectStatus(await ctx.other.delete(`/lab-results/${ctx.result.id}`), 403, 'another doctor');
    expectOk(await ctx.lab.delete(`/lab-results/${ctx.result.id}`), 'uploader deletes');
    expectOk(await ctx.sa.delete(`/lab-results/${ctx.external.id}`), 'super admin deletes');
    expectStatus(await ctx.sa.delete(`/lab-results/${ctx.external.id}`), 404, 'already deleted');
    const list = expectStatus(await ctx.sa.get(`/lab-results?patientId=${ctx.patient.id}`), 200, 'list').data;
    expect(list.items.length === 0, 'none left', list.items);
    const pending = expectStatus(await ctx.lab.get('/lab-results/pending'), 200, 'pending').data;
    expect(pending.items.some((i) => i.ticketId === ctx.visit.ticket.id), 'the visit waits for a result again');
  }],

  ['the department flag drives the pending list', async () => {
    const departments = expectStatus(await ctx.sa.get('/departments?all=true'), 200, 'departments').data;
    const list = Array.isArray(departments) ? departments : departments.items;
    const lab = list.find((d) => d.code === 'LAB');
    expect(lab?.issuesResults === true, 'LAB issues results', lab);
    expectOk(await ctx.sa.patch(`/departments/${lab.id}`, { issuesResults: false }), 'turn off');
    try {
      const pending = expectStatus(await ctx.lab.get('/lab-results/pending'), 200, 'pending').data;
      expect(pending.enabled === false && pending.items.length === 0, 'laborant has no pending list now', pending);
    } finally {
      expectOk(await ctx.sa.patch(`/departments/${lab.id}`, { issuesResults: true }), 'turn back on');
    }
  }],

  ['the bot search setting is saved', async () => {
    const before = expectStatus(await ctx.sa.get('/settings'), 200, 'settings').data;
    expect(before.telegramSearchEnabled === true, 'on by default', before.telegramSearchEnabled);
    expectOk(await ctx.sa.patch('/settings', { telegramSearchEnabled: false }), 'turn off');
    try {
      const after = expectStatus(await ctx.sa.get('/settings'), 200, 'settings').data;
      expect(after.telegramSearchEnabled === false, 'off', after.telegramSearchEnabled);
    } finally {
      expectOk(await ctx.sa.patch('/settings', { telegramSearchEnabled: true }), 'turn back on');
    }
  }],

  ['clean-up: finish the visit', async () => {
    expectOk(await ctx.lab.post(`/queues/${ctx.visit.ticket.id}/complete`, {}), 'complete');
  }],
];

await runScenarios('Lab results smoke', scenarios, ctx);
if (ctx.labDoctor) await manageRight(true);
