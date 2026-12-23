// Samples sent to another laboratory: due day, overdue list, the answer, and its source on the result and the protocol.
//   node test/smoke/lab-referrals.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { expect, expectOk, expectStatus, manager, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const minute = () => `${new Date().toISOString().slice(0, 16)}:00.000Z`; // as a form sends it
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const body = (sampleIds, over = {}) => ({ sampleIds, destination: `Laboratoriya ${ctx.tag}`, testIds: [ctx.a.id], sentAt: minute(), dueOn: day(3), ...over });
const send = (ids, over) => ctx.sa.post('/lab-referrals', body(ids, over));
const receive = (r, over = {}) => ctx.sa.post(`/lab-referrals/${r.id}/receive`, { receivedAt: minute(), documentNumber: '45', documentDate: day(0), ...over });

const scenarios = [
  ['sent, once per test', async () => {
    ctx.sa = await superAdmin();
    ctx.mgr = await manager();
    ctx.reg = await registrar();
    ctx.tag = uid();
    const test = async (code) => expectStatus(await ctx.sa.post('/lab-tests', { code: `${code}${ctx.tag}`, name: `${code} ${ctx.tag}`, unit: 'u' }), 201, code).data;
    ctx.a = await test('TA');
    ctx.b = await test('TB');
    [ctx.ticket] = await sql(`SELECT t.id, t.patient_id FROM queue_tickets t WHERE t.status <> 'CANCELLED' AND t.patient_id IS NOT NULL ORDER BY t.created_at LIMIT 1`);
    ctx.samples = expectStatus(await ctx.sa.post('/lab-samples', { patientId: ctx.ticket.patient_id, queueTicketId: ctx.ticket.id, sampleType: `Zardob ${ctx.tag}`, count: 3 }), 201, 'samples').data;
    const [s1, s2, s3] = ctx.samples.map((s) => s.id);
    expect(expectOk(await ctx.sa.get(`/lab-referrals/samples?search=${ctx.tag}`), 'samples').data.length === 3, 'can be sent');
    expectStatus(await send([s1], { testIds: [] }), 400, 'nothing asked');
    expectStatus(await send([s1], { dueOn: day(-2) }), 400, 'due before sending');
    expectStatus(await ctx.reg.post('/lab-referrals', body([s1])), 403, 'registrar');
    expectOk(await ctx.sa.patch(`/lab-samples/${s3}/status`, { status: 'REJECTED', reason: 'Gemoliz' }), 'reject');
    expectStatus(await send([s3]), 409, 'rejected sample');
    [ctx.r1, ctx.r2] = expectStatus(await send([s1, s2]), 201, 'send').data;
    expect(ctx.r1.state === 'SENT' && ctx.r1.overdueDays === 0 && ctx.r1.tests.length === 1 && ctx.r1.sample.source, 'sent', ctx.r1);
    expectStatus(await send([s1]), 409, 'already sent');
  }],

  ['overdue, postponed, cancelled', async () => {
    const overdue = async () => expectOk(await ctx.sa.get(`/lab-referrals?state=OVERDUE&search=Laboratoriya ${ctx.tag}`), 'overdue').data;
    const before = expectOk(await ctx.sa.get('/lab-referrals/summary'), 'summary').data;
    expect((await overdue()).length === 0, 'not yet');
    await sql(`UPDATE lab_referrals SET sent_at = sent_at - interval '10 days', due_on = due_on - 5 WHERE id = $1`, [ctx.r2.id]);
    const [late] = await overdue();
    expect(late?.id === ctx.r2.id && late.overdueDays >= 1, 'overdue', late);
    const after = expectOk(await ctx.sa.get('/lab-referrals/summary'), 'summary').data;
    expect(after.overdue === before.overdue + 1 && after.sent === before.sent, 'counted', after);
    expect(expectOk(await ctx.sa.patch(`/lab-referrals/${ctx.r2.id}/due`, { dueOn: day(2) }), 'postpone').data.overdueDays === 0, 'postponed');
    expect(expectStatus(await ctx.sa.post(`/lab-referrals/${ctx.r2.id}/cancel`, { reason: 'Yuborilmadi' }), 201, 'cancel').data.state === 'CANCELLED', 'cancelled');
    expectStatus(await receive(ctx.r2), 409, 'cancelled has no answer');
    const x = await ctx.sa.raw(`/lab-referrals/export?search=${ctx.tag}`);
    expect(x.status === 200 && x.buffer.subarray(0, 2).toString() === 'PK', 'xlsx');
  }],

  ['the result names the other laboratory', async () => {
    const report = expectStatus(await ctx.mgr.post('/lab-reports', { patientId: ctx.ticket.patient_id, queueTicketId: ctx.ticket.id, title: `Tashqi ${ctx.tag}`, testIds: [ctx.a.id, ctx.b.id] }), 201, 'report').data;
    const url = `/lab-reports/${report.id}`;
    expect(report.external.length === 1 && report.external[0].testId === ctx.a.id && report.external[0].receivedAt === null, 'awaited', report.external);
    expectStatus(await receive(ctx.r1, { receivedAt: ago(60 * 24) }), 400, 'before sending');
    expect(expectStatus(await receive(ctx.r1, { documentNumber: '44' }), 201, 'receive').data.state === 'RECEIVED', 'received');
    expect(expectStatus(await receive(ctx.r1), 201, 'correct').data.documentNumber === '45', 'corrected');
    expectStatus(await ctx.sa.post(`/lab-referrals/${ctx.r1.id}/cancel`, { reason: 'xato' }), 409, 'answered');
    expectOk(await ctx.mgr.put(url, { values: [{ testId: ctx.a.id, value: '5' }, { testId: ctx.b.id, value: '7' }] }), 'enter');
    expectOk(await ctx.mgr.post(`${url}/submit`), 'submit');
    const done = expectOk(await ctx.sa.post(`${url}/approve`), 'approve').data;
    expect(done.external.length === 1 && done.external[0].documentNumber === '45' && done.external[0].destination === `Laboratoriya ${ctx.tag}`, 'source', done.external);
    expectStatus(await receive(ctx.r1), 409, 'the approved result keeps its document');
  }],

  ['the same for the protocol of a site sample', async () => {
    const act = expectStatus(await ctx.sa.post('/sampling-acts', { organization: `Tashkilot ${ctx.tag}`, objectName: 'Oshxona', sampledAt: ago(90), deliveredAt: ago(20), samplerName: 'Namunachi', samples: [{ kind: 'WATER', name: 'Quduq suvi' }] }), 201, 'act').data;
    const set = expectStatus(await ctx.sa.post('/requirement-sets', { name: `Talab ${ctx.tag}`, kind: 'WATER', objectDocument: 'Hujjat', items: [{ testId: ctx.a.id, high: 10 }] }), 201, 'set').data;
    const p = expectStatus(await ctx.mgr.post('/test-protocols', { sampleId: act.samples[0].id, requirementSetId: set.id }), 201, 'protocol').data;
    const [r] = expectStatus(await send([act.samples[0].id]), 201, 'send').data;
    expect(r.sample.source.includes('Quduq suvi'), 'object', r.sample);
    expectStatus(await receive(r), 201, 'receive');
    const view = expectOk(await ctx.mgr.put(`/test-protocols/${p.id}`, { values: [{ testId: ctx.a.id, value: '4' }] }), 'enter').data;
    expect(view.external.length === 1 && view.external[0].receivedAt, 'source', view.external);
    const pdf = await ctx.mgr.raw(`/test-protocols/${p.id}/pdf`);
    expect(pdf.status === 200 && pdf.buffer.subarray(0, 4).toString() === '%PDF', 'pdf');
  }],
];

await runScenarios('lab-referrals', scenarios, ctx);
