// Bacteriology results: catalogs, microorganisms with antibiotic sensitivity, preliminary then final result.
//   node test/smoke/microbiology.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { expect, expectOk, expectStatus, manager, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const isPdf = (r) => r.status === 200 && r.buffer.subarray(0, 5).toString() === '%PDF-';
const url = () => `/lab-reports/${ctx.report.id}`;
/** Names and readings are made-up test data. */
const isolate = (sensitivities, over = {}) => ({ organismId: ctx.org.id, quantity: '10^5 KHB/ml', sensitivities, ...over });
const save = (body) => ctx.mgr.put(url(), body);
const results = async () => (await sql(`SELECT count(*)::int AS n FROM lab_results WHERE lab_report_id = $1`, [ctx.report.id]))[0].n;

const scenarios = [
  ['catalogs: unique names, panel, permissions', async () => {
    ctx.sa = await superAdmin();
    ctx.mgr = await manager();
    ctx.reg = await registrar();
    ctx.tag = uid();
    const named = (list, name) => list.find((x) => x.name === name);
    const antibiotic = async (name) => named(expectStatus(await ctx.sa.post('/lab-microbiology/antibiotics', { name: `${name} ${ctx.tag}` }), 201, name).data.antibiotics, `${name} ${ctx.tag}`);
    ctx.a = await antibiotic('Dori A');
    ctx.b = await antibiotic('Dori B');
    ctx.c = await antibiotic('Dori C');
    const taken = await ctx.sa.post('/lab-microbiology/antibiotics', { name: `DORI A ${ctx.tag}` });
    expect(taken.status === 409 && taken.error.code === 'NAME_TAKEN', 'name taken', taken.body);
    const body = { name: `Mikrob ${ctx.tag}`, antibioticIds: [ctx.b.id, ctx.a.id] };
    ctx.org = named(expectStatus(await ctx.sa.post('/lab-microbiology/organisms', body), 201, 'organism').data.organisms, body.name);
    expect(ctx.org.antibioticIds.join() === [ctx.b.id, ctx.a.id].join(), 'panel order', ctx.org);
    const renamed = expectOk(await ctx.sa.put(`/lab-microbiology/organisms/${ctx.org.id}`, { name: `${body.name} x` }), 'rename').data;
    expect(named(renamed.organisms, `${body.name} x`)?.antibioticIds.length === 2, 'panel left unchanged');
    expectStatus(await ctx.reg.get('/lab-microbiology'), 403, 'registrar');
    const test = async (code) => expectStatus(await ctx.sa.post('/lab-tests', { code: `${code}${ctx.tag}`, name: `${code} ${ctx.tag}`, resultType: 'TEXT' }), 201, code).data;
    [ctx.t1, ctx.t2] = [await test('MIC1'), await test('MIC2')];
    const [visit] = await sql(
      `SELECT t.id, t.patient_id FROM queue_tickets t JOIN payments p ON p.id = t.payment_id AND p.deleted_at IS NULL
        WHERE p.status = 'PAID' AND NOT EXISTS (SELECT 1 FROM lab_reports r WHERE r.queue_ticket_id = t.id) ORDER BY t.created_at DESC LIMIT 1`,
    );
    expect(visit, 'needs a paid visit (demo data)');
    ctx.report = expectStatus(await ctx.mgr.post('/lab-reports', { patientId: visit.patient_id, queueTicketId: visit.id, title: `Ekma ${ctx.tag}`, testIds: [ctx.t1.id, ctx.t2.id] }), 201, 'report').data;
  }],

  ['microorganisms: validation and saving', async () => {
    const bad = async (s, what) => expectStatus(await save({ isolates: [isolate(s)] }), 400, what);
    await bad([{ antibioticId: ctx.a.id, category: 'X' }], 'category');
    await bad([{ antibioticId: ctx.a.id, zoneMm: 300 }], 'zone');
    await bad([{ antibioticId: ctx.a.id, mic: 'ko‘p' }], 'mic');
    await bad([{ antibioticId: ctx.a.id }, { antibioticId: ctx.a.id }], 'twice');
    await bad([{ antibioticId: ctx.org.id }], 'unknown antibiotic');
    const empty = await ctx.mgr.post(`${url()}/submit`);
    expect(empty.status === 400 && empty.error.code === 'REPORT_EMPTY', 'nothing entered', empty.body);
    const r = expectOk(await save({ isolates: [isolate([{ antibioticId: ctx.b.id, zoneMm: 21.5 }, { antibioticId: ctx.a.id, mic: '<=0,5', category: 'S' }, { antibioticId: ctx.c.id }])], sensitivityStandard: 'Test mezon' }), 'save').data;
    const x = r.isolates[0];
    expect(x.sensitivities.length === 3 && x.sensitivities[0].zoneMm === 21.5 && x.sensitivities[1].mic === '<=0,5' && r.sensitivityStandard === 'Test mezon', 'stored in order', r);
    const other = expectOk(await save({ conclusion: 'x' }), 'save another field').data;
    expect(other.isolates.length === 1, 'left out = unchanged');
  }],

  ['preliminary result: two people, kept for the staff, report stays open', async () => {
    const open = await ctx.mgr.post(`${url()}/submit`, { preliminary: true });
    expect(open.status === 400 && open.error.code === 'SENSITIVITY_INCOMPLETE', 'measured without S/I/R', open.body);
    expectOk(await save({ isolates: [isolate([{ antibioticId: ctx.b.id, zoneMm: 21.5, category: 'R' }, { antibioticId: ctx.c.id }])], values: [{ testId: ctx.t1.id, value: 'Bor' }, { testId: ctx.t2.id }] }), 'read');
    const sent = expectOk(await ctx.mgr.post(`${url()}/submit`, { preliminary: true }), 'submit').data;
    expect(sent.isPreliminary && sent.status === 'SUBMITTED' && sent.values.length === 2, 'open rows kept', sent);
    const returned = expectOk(await ctx.sa.post(`${url()}/return`, { reason: 'Qayta ko‘ring' }), 'return').data;
    expect(!returned.isPreliminary && returned.status === 'DRAFT', 'returned', returned);
    expectOk(await ctx.mgr.post(`${url()}/submit`, { preliminary: true }), 'again');
    const own = await ctx.mgr.post(`${url()}/approve`);
    expect(own.status === 403 && own.error.code === 'SAME_PERSON', 'own approval', own.body);
    const r = expectOk(await ctx.sa.post(`${url()}/approve`), 'approve').data;
    expect(r.status === 'DRAFT' && r.preliminaries.length === 1 && r.labResultId === null && r.values.length === 2, 'open again', r);
    expect((await results()) === 0, 'nothing released to the patient');
    expect(isPdf(await ctx.mgr.raw(`${url()}/preliminaries/${r.preliminaries[0].id}/pdf`)), 'stored pdf');
    expectStatus(await ctx.reg.raw(`${url()}/preliminaries/${r.preliminaries[0].id}/pdf`), 403, 'registrar pdf');
    await sql(`UPDATE lab_reports SET queue_ticket_id = NULL WHERE id = $1`, [ctx.report.id]);
    const unpaid = await ctx.mgr.raw(`${url()}/preliminaries/${r.preliminaries[0].id}/pdf`);
    await sql(`UPDATE lab_reports SET queue_ticket_id = $2 WHERE id = $1`, [ctx.report.id, ctx.report.queueTicket.id]);
    expect(unpaid.status === 409, 'without a paid visit nothing is handed out');
    const del = await ctx.mgr.delete(url());
    expect(del.status === 409 && del.error.code === 'PRELIMINARY_ISSUED', 'cannot delete', del.body);
  }],

  ['final result: empty rows dropped, released once', async () => {
    const sent = expectOk(await ctx.mgr.post(`${url()}/submit`), 'submit without a body').data;
    expect(!sent.isPreliminary && sent.values.length === 1 && sent.isolates[0].sensitivities.length === 1, 'empty rows dropped', sent);
    const r = expectOk(await ctx.sa.post(`${url()}/approve`), 'approve').data;
    expect(r.status === 'APPROVED' && r.labResultId && r.preliminaries.length === 1, 'approved', r);
    expect((await results()) === 1, 'one file for the patient');
    expect(isPdf(await ctx.mgr.raw(`${url()}/pdf`)), 'final pdf');
    ctx.revoked = expectOk(await ctx.sa.post(`${url()}/revoke`, { reason: 'Test yakuni' }), 'revoke').data;
    expect(ctx.revoked.isolates.length === 1, 'microorganisms stay');
  }],

  ['clean-up', async () => {
    for (const x of [ctx.a, ctx.b, ctx.c]) expectOk(await ctx.sa.put(`/lab-microbiology/antibiotics/${x.id}`, { name: x.name, isActive: false }), 'off');
    expectOk(await ctx.sa.put(`/lab-microbiology/organisms/${ctx.org.id}`, { name: ctx.org.name, isActive: false }), 'off');
    for (const t of [ctx.t1, ctx.t2]) expectOk(await ctx.sa.patch(`/lab-tests/${t.id}`, { isActive: false }), 'off');
  }],
];

await runScenarios('microbiology', scenarios, ctx);
