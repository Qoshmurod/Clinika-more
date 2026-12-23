// A test another laboratory does takes no reagents here: before and after the day was deducted, cancelled, partly done here.
//   node test/smoke/referral-reagents.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { expect, expectOk, expectStatus, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const day = (n) => new Date(Date.now() + 5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10); // Asia/Tashkent
const run = async (r) => (await sql(`SELECT tests, expected::float AS expected, deducted::float AS deducted FROM reagent_norm_runs WHERE reagent_id = $1 AND day = $2`, [r.id, ctx.day]))[0];
const stock = async (r) => expectOk(await ctx.sa.get(`/reagents/${r.id}`), 'reagent').data.quantity;
const send = async (sampleId, testIds, over = {}) =>
  expectStatus(await ctx.sa.post('/lab-referrals', { sampleIds: [sampleId], destination: `Lab ${ctx.tag}`, testIds, sentAt: new Date().toISOString(), dueOn: day(3), ...over }), 201, 'send').data[0];
const cancel = async (r) => expectStatus(await ctx.sa.post(`/lab-referrals/${r.id}/cancel`, { reason: 'Yuborilmadi' }), 201, 'cancel');
const both = async (n1, n2, label) => {
  const [a, b] = [await run(ctx.r1), await run(ctx.r2)];
  expect(a.tests === n1 && b.tests === n2 && a.expected === n1 && b.expected === n2 && a.deducted === n1 && b.deducted === n2, label, { a, b });
};
const staffTests = async () => {
  const report = expectOk(await ctx.sa.get(`/lab-control/reagents/staff-usage?dateFrom=${ctx.day}&dateTo=${ctx.day}`), 'staff').data;
  return report.staff.flatMap((p) => p.services).filter((s) => s.service.id === ctx.service).reduce((n, s) => n + s.tests, 0);
};

const scenarios = [
  ['set-up: a two-stage service on three visits of a past day', async () => {
    ctx.sa = await superAdmin();
    ctx.tag = uid();
    ctx.start = (await sql(`SELECT now() AS t`))[0].t;
    const [busy] = await sql(`SELECT to_char(queue_date, 'YYYY-MM-DD') AS day FROM queue_tickets WHERE status <> 'CANCELLED' AND patient_id IS NOT NULL AND queue_date BETWEEN $1 AND $2 GROUP BY 1 HAVING count(*) >= 3 ORDER BY 1 DESC LIMIT 1`, [day(-8), day(-2)]);
    expect(busy, 'needs visits in the last days (demo data)');
    ctx.day = busy.day;
    ctx.tickets = await sql(`SELECT id, patient_id FROM queue_tickets WHERE status <> 'CANCELLED' AND patient_id IS NOT NULL AND queue_date = $1 ORDER BY id LIMIT 3`, [ctx.day]);
    [{ id: ctx.service }] = await sql(`INSERT INTO services (department_id, name, code, price) SELECT department_id, $1, $2, 1000 FROM services LIMIT 1 RETURNING id`, [`Xizmat ${ctx.tag}`, `S${ctx.tag}`]);
    const test = async (c) => expectStatus(await ctx.sa.post('/lab-tests', { code: `${c}${ctx.tag}`, name: `${c} ${ctx.tag}`, unit: 'u' }), 201, c).data.id;
    [ctx.a, ctx.b] = [await test('RA'), await test('RB')];
    ctx.lines = [];
    for (const t of ctx.tickets) ctx.lines.push((await sql(`INSERT INTO queue_ticket_services (ticket_id, service_id, service_name) VALUES ($1, $2, 'x') RETURNING id`, [t.id, ctx.service]))[0].id);
    for (const id of [ctx.a, ctx.b]) await sql(`INSERT INTO service_lab_tests (service_id, test_id) VALUES ($1, $2)`, [ctx.service, id]);
    const reagent = async (n) => expectStatus(await ctx.sa.post('/reagents', { name: `${n} ${ctx.tag}`, unit: 'dona', initialQuantity: 100 }), 201, n).data;
    [ctx.r1, ctx.r2] = [await reagent('R1'), await reagent('R2')];
    expectOk(await ctx.sa.put(`/lab-control/norms/by-service/${ctx.service}`, { items: [{ reagentId: ctx.r1.id, amount: 1, stage: 1 }, { reagentId: ctx.r2.id, amount: 1, stage: 2 }], stages: ['Ekish', 'Tasdiqlash'] }), 'norms');
    await sql(`UPDATE reagent_norms SET created_at = now() - interval '15 days' WHERE service_id = $1`, [ctx.service]);
    ctx.samples = [];
    for (const t of ctx.tickets) ctx.samples.push(expectStatus(await ctx.sa.post('/lab-samples', { patientId: t.patient_id, queueTicketId: t.id, sampleType: 'Qon', count: 1 }), 201, 'sample').data[0].id);
  }],

  ['sent before the deduction: not deducted, not in the staff report', async () => {
    expect((await staffTests()) === 3, 'three tests');
    ctx.first = await send(ctx.samples[0], [ctx.a, ctx.b]);
    expect((await staffTests()) === 2, 'two tests done here');
    expectOk(await ctx.sa.post('/lab-control/norms/run'), 'deduction');
    await both(2, 2, 'the sent test is not deducted');
    const list = expectOk(await ctx.sa.get(`/lab-control/stage-stops?day=${ctx.day}&serviceId=${ctx.service}`), 'stages').data;
    expect(list.lines.filter((l) => l.sentOut).length === 1, 'shown as sent out', list.lines);
  }],

  ['sent after the deduction: given back once every indicator is sent', async () => {
    const before = await stock(ctx.r1);
    const half = await send(ctx.samples[1], [ctx.a]);
    await both(2, 2, 'one indicator of two still runs here');
    const rest = await send(ctx.samples[1], [ctx.b]);
    await both(1, 1, 'both indicators are away');
    expect((await stock(ctx.r1)) === before + 1, 'back in stock');
    await cancel(rest);
    await both(2, 2, 'cancelled: taken again');
    expect((await stock(ctx.r1)) === before, 'stock as before');
    await cancel(half);
    const [audit] = await sql(`SELECT count(*)::int AS n FROM audit_logs WHERE entity = 'LabReferralUsage' AND entity_id = $1 AND created_at >= $2`, [ctx.service, ctx.start]);
    expect(audit.n === 2, 'both re-counts audit-logged', audit);
  }],

  ['partly done here: the marked stage counts; done here too changes nothing', async () => {
    await cancel(await send(ctx.samples[1], [ctx.a, ctx.b], { doneHere: true }));
    await both(2, 2, 'done here too');
    expectOk(await ctx.sa.put(`/lab-control/stage-stops/${ctx.lines[1]}`, { stage: 1 }), 'mark stage 1');
    await both(2, 1, 'marked');
    await send(ctx.samples[1], [ctx.a, ctx.b]);
    await both(2, 1, 'the stage done here stays');
    await cancel(ctx.first);
    await both(3, 2, 'the first sending cancelled after the deduction');
  }],

  ['a site sample: the services of its protocol', async () => {
    const at = (m) => new Date(Date.now() - m * 60_000).toISOString();
    const act = expectStatus(await ctx.sa.post('/sampling-acts', { organization: `T ${ctx.tag}`, objectName: 'O', sampledAt: at(90), deliveredAt: at(20), samplerName: 'N', samples: [{ kind: 'WATER', name: 'Suv' }] }), 201, 'act').data;
    const set = expectStatus(await ctx.sa.post('/requirement-sets', { name: `Set ${ctx.tag}`, kind: 'WATER', objectDocument: 'H', items: [{ testId: ctx.a, high: 1 }] }), 201, 'set').data;
    const p = expectStatus(await ctx.sa.post('/test-protocols', { sampleId: act.samples[0].id, requirementSetId: set.id }), 201, 'protocol').data;
    await sql(`INSERT INTO test_protocol_services (protocol_id, service_id, quantity, day) VALUES ($1, $2, 2, $3)`, [p.id, ctx.service, ctx.day]);
    expect((await staffTests()) === 5, 'three visits and two analyses of the site sample');
    await send(act.samples[0].id, [ctx.a, ctx.b]);
    expect((await staffTests()) === 3, 'done elsewhere');
    await both(3, 2, 'the site analyses are left out of the re-count');
  }],

  ['clean-up', async () => {
    expectOk(await ctx.sa.put(`/lab-control/norms/by-service/${ctx.service}`, { items: [], stages: [] }), 'norms off');
    await sql(`UPDATE services SET is_active = false WHERE id = $1`, [ctx.service]);
    for (const r of [ctx.r1, ctx.r2]) expectOk(await ctx.sa.patch(`/reagents/${r.id}`, { isActive: false }), 'deactivate');
  }],
];

await runScenarios('reagents of sent samples', scenarios, ctx);
