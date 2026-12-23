// Positive findings with notifications, registration journals and the yearly report.
//   node test/smoke/lab-registers.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { expect, expectOk, expectStatus, manager, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const isXlsx = (r) => r.status === 200 && r.buffer.subarray(0, 2).toString() === 'PK';
const reportUrl = () => `/lab-reports/${ctx.report.id}`;
/** Found by the text every name of this run carries. */
const findings = async (query = '') => expectOk(await ctx.sa.get(`/lab-findings?search=${ctx.tag}${query}`), 'findings').data;
const issue = async (url, body) => {
  expectOk(await ctx.mgr.post(`${url}/submit`, body), 'submit');
  return expectOk(await ctx.sa.post(`${url}/approve`), 'approve').data;
};
const enter = (value, isolates = []) => ctx.mgr.put(reportUrl(), { values: [{ testId: ctx.test.id, value }, { testId: ctx.num.id, value: '5' }], isolates });
const count = async (section, name) => {
  const { rows } = expectOk(await ctx.sa.get('/lab-journals/statistics'), 'statistics').data;
  return rows.find((r) => r.section === section && r.name === name)?.total;
};

const scenarios = [
  ['catalog: what counts as positive', async () => {
    ctx.sa = await superAdmin();
    ctx.mgr = await manager();
    ctx.reg = await registrar();
    ctx.tag = uid();
    const body = { code: `POS${ctx.tag}`, name: `Belgi ${ctx.tag}`, resultType: 'OPTION', options: ['Manfiy', 'Musbat'] };
    expectStatus(await ctx.sa.post('/lab-tests', { ...body, positiveAnswers: ['Boshqa'] }), 400, 'not an answer');
    expectStatus(await ctx.sa.post('/lab-tests', { ...body, resultType: 'NUMBER', options: [], positiveAnswers: ['5'] }), 400, 'number');
    ctx.test = expectStatus(await ctx.sa.post('/lab-tests', body), 201, 'test').data;
    expect(ctx.test.positiveAnswers.length === 0, 'nothing assumed', ctx.test);
    ctx.test = expectOk(await ctx.sa.patch(`/lab-tests/${ctx.test.id}`, { positiveAnswers: ['Musbat'] }), 'positive').data;
    ctx.num = expectStatus(await ctx.sa.post('/lab-tests', { code: `NUM${ctx.tag}`, name: `Son ${ctx.tag}`, unit: 'g/l' }), 201, 'number').data;
    const named = (r, name) => r.data.organisms.find((o) => o.name === name);
    ctx.org = named(expectStatus(await ctx.sa.post('/lab-microbiology/organisms', { name: `Mikrob ${ctx.tag}` }), 201, 'organism'), `Mikrob ${ctx.tag}`);
    expect(ctx.org.isReportable === false, 'not reportable by default', ctx.org);
    expect(named(expectOk(await ctx.sa.put(`/lab-microbiology/organisms/${ctx.org.id}`, { name: ctx.org.name, isReportable: true }), 'reportable'), ctx.org.name).isReportable, 'reportable');
    expectStatus(await ctx.reg.get('/lab-findings'), 403, 'registrar findings');
    expectStatus(await ctx.reg.get('/lab-journals'), 403, 'registrar journals');
    const [visit] = await sql(
      `SELECT t.id, t.patient_id FROM queue_tickets t JOIN payments p ON p.id = t.payment_id AND p.deleted_at IS NULL
        WHERE p.status = 'PAID' AND NOT EXISTS (SELECT 1 FROM lab_reports r WHERE r.queue_ticket_id = t.id)
          AND NOT EXISTS (SELECT 1 FROM lab_samples s WHERE s.queue_ticket_id = t.id) ORDER BY t.created_at DESC LIMIT 1`,
    );
    expect(visit, 'needs a paid visit (demo data)');
    const sample = expectStatus(await ctx.sa.post('/lab-samples', { patientId: visit.patient_id, queueTicketId: visit.id, sampleType: 'Qon' }), 201, 'sample').data;
    ctx.barcode = (Array.isArray(sample) ? sample[0] : sample).barcode;
    ctx.report = expectStatus(await ctx.mgr.post('/lab-reports', { patientId: visit.patient_id, queueTicketId: visit.id, title: `Natija ${ctx.tag}`, testIds: [ctx.test.id, ctx.num.id] }), 201, 'report').data;
  }],

  ['patient finding: preliminary, notified, changed by the final result', async () => {
    expectOk(await enter('Musbat'), 'enter');
    expect((await findings()).length === 0, 'a draft is not a finding');
    await issue(reportUrl(), { preliminary: true });
    let [f] = await findings('&state=OPEN');
    expect(f.isPreliminary && f.items.length === 1 && f.items[0].value === 'Musbat' && f.patient && !f.site, 'preliminary finding', f);
    const url = `/lab-findings/${f.id}`;
    expectStatus(await ctx.sa.post(`${url}/notifications`, { recipient: 'Test qabul qiluvchi', notifiedAt: ago(-60) }), 400, 'future');
    expectStatus(await ctx.sa.post(`${url}/notifications`, { notifiedAt: ago(1) }), 400, 'recipient');
    expectStatus(await ctx.reg.post(`${url}/notifications`, { recipient: 'Test', notifiedAt: ago(1) }), 403, 'registrar');
    f = expectStatus(await ctx.sa.post(`${url}/notifications`, { recipient: 'Test qabul qiluvchi', channel: 'Telefon', reference: '12', notifiedAt: ago(1) }), 201, 'notify').data;
    expect(f.state === 'NOTIFIED' && f.notifications[0].reference === '12' && f.notifications[0].createdBy, 'notified', f);
    expectOk(await enter('Musbat', [{ organismId: ctx.org.id, quantity: '10^4', sensitivities: [] }]), 'organism');
    await issue(reportUrl());
    [f] = await findings();
    expect(f.state === 'OPEN' && !f.isPreliminary && f.items.length === 2 && f.notifications.length === 1, 'changed: to be reported again', f);
    f = expectOk(await ctx.sa.delete(`${url}/notifications/${f.notifications[0].id}`), 'remove').data;
    expect(f.notifications.length === 0, 'removed');
    f = expectOk(await ctx.sa.put(`${url}/not-required`, { reason: 'Avval xabar berilgan' }), 'not required').data;
    expect(f.state === 'NOT_REQUIRED' && f.notRequiredBy, 'not required', f);
    f = expectOk(await ctx.sa.delete(`${url}/not-required`), 'clear').data;
    expect(f.state === 'OPEN', 'open again');
    expect(isXlsx(await ctx.sa.raw(`/lab-findings/export?search=${ctx.tag}`)), 'xlsx');
  }],

  ['journal: own columns, results, excel', async () => {
    const columns = ['NUMBER', 'BARCODE', 'SUBJECT', 'RESULT', 'POSITIVE', 'EMPTY', 'EMPTY'].map((key, i) => ({ key, title: `Ustun ${i + 1}` }));
    const body = { name: `Jurnal ${ctx.tag}`, source: 'PATIENT', serviceIds: [], columns };
    expectStatus(await ctx.sa.post('/lab-journals', { ...body, columns: [] }), 400, 'no columns');
    expectStatus(await ctx.sa.post('/lab-journals', { ...body, columns: [{ key: 'XYZ', title: 'x' }] }), 400, 'unknown column');
    ctx.journal = expectStatus(await ctx.sa.post('/lab-journals', body), 201, 'journal').data;
    const taken = await ctx.sa.post('/lab-journals', { ...body, name: body.name.toUpperCase() });
    expect(taken.status === 409 && taken.error.code === 'NAME_TAKEN', 'taken', taken.body);
    ctx.rowsOf = async (query = '') => expectOk(await ctx.sa.get(`/lab-journals/${ctx.journal.id}/rows?limit=100${query}`), 'rows').data;
    const row = (await ctx.rowsOf()).find((r) => r[1] === ctx.barcode);
    expect(row?.[3] === `Belgi ${ctx.tag}: Musbat; Son ${ctx.tag}: 5 g/l; Mikrob ${ctx.tag} (10^4)` && row[4] === '+' && row[6] === '', 'row', row);
    const first = await ctx.rowsOf('');
    const second = expectOk(await ctx.sa.get(`/lab-journals/${ctx.journal.id}/rows?limit=1&page=2`), 'page 2').data;
    if (first.length > 1) expect(second[0][0] === '2', 'numbers go on across pages', second);
    expectStatus(await ctx.sa.get(`/lab-journals/${ctx.journal.id}/rows?dateFrom=2024-01-01&dateTo=2026-01-01`), 400, 'too long');
    expect(isXlsx(await ctx.sa.raw(`/lab-journals/${ctx.journal.id}/export`)), 'xlsx');
    const [service] = await sql(`SELECT s.id FROM services s WHERE NOT EXISTS (SELECT 1 FROM queue_ticket_services q WHERE q.service_id = s.id) LIMIT 1`);
    if (service) {
      expectOk(await ctx.sa.put(`/lab-journals/${ctx.journal.id}`, { ...body, serviceIds: [service.id] }), 'other service');
      expect(!(await ctx.rowsOf()).some((r) => r[1] === ctx.barcode), 'filtered by service');
    }
    expectOk(await ctx.sa.put(`/lab-journals/${ctx.journal.id}`, { ...body, source: 'SITE' }), 'site only');
    expect(!(await ctx.rowsOf()).some((r) => r[1] === ctx.barcode), 'patient sample left out');
  }],

  ['yearly report, then the result is revoked', async () => {
    const t = await count('TESTS', ctx.test.name);
    expect(t.count === 1 && t.positive === 1, 'indicator', t);
    expect((await count('ORGANISMS', ctx.org.name)).count === 1, 'organism');
    expect(isXlsx(await ctx.sa.raw('/lab-journals/statistics/export')), 'xlsx');
    expectStatus(await ctx.sa.get('/lab-journals/statistics?year=2099'), 400, 'future year');
    expectOk(await ctx.sa.post(`${reportUrl()}/revoke`, { reason: 'Test xato' }), 'revoke');
    let [f] = await findings();
    expect(f.state === 'WITHDRAWN' && f.withdrawReason === 'Test xato', 'withdrawn', f);
    const closed = await ctx.sa.put(`/lab-findings/${f.id}/not-required`, { reason: 'xx' });
    expect(closed.status === 409 && closed.error.code === 'FINDING_WITHDRAWN', 'withdrawn is closed', closed.body);
    expect((await count('TESTS', ctx.test.name)) === undefined, 'not counted any more');
    expectOk(await enter('Manfiy'), 'negative');
    await issue(reportUrl());
    [f] = await findings();
    expect(f.state === 'WITHDRAWN', 'negative stays withdrawn', f);
    expect((await count('TESTS', ctx.test.name)).positive === 0, 'negative counted');
  }],

  ['site sample that does not meet its requirement', async () => {
    const act = expectStatus(
      await ctx.sa.post('/sampling-acts', { organization: `Test tashkilot ${ctx.tag}`, objectName: 'Oshxona', sampledAt: ago(90), deliveredAt: ago(20), samplerName: 'Test Namunachi', samples: [{ kind: 'WATER', name: 'Suv 1' }, { kind: 'WATER', name: 'Suv 2' }] }),
      201,
      'act',
    ).data;
    const set = expectStatus(await ctx.sa.post('/requirement-sets', { kind: 'WATER', name: `Test ${ctx.tag}`, objectDocument: 'Test hujjat', methodDocument: 'Test usul', items: [{ testId: ctx.num.id, high: 3 }] }), 201, 'set').data;
    const run = async (sample, value) => {
      const p = expectStatus(await ctx.mgr.post('/test-protocols', { sampleId: sample.id, requirementSetId: set.id }), 201, 'protocol').data;
      const today = new Date().toISOString().slice(0, 10);
      expectOk(await ctx.mgr.put(`/test-protocols/${p.id}`, { testedFrom: today, testedTo: today, values: [{ testId: ctx.num.id, value }] }), 'values');
      return issue(`/test-protocols/${p.id}`);
    };
    await run(act.samples[1], '2');
    const p = await run(act.samples[0], '4');
    const site = (await findings()).filter((f) => f.site);
    expect(site.length === 1 && site[0].site.barcode === act.samples[0].barcode && site[0].items[0].value === '4 g/l' && !site[0].patient, 'only the one above the limit', site);
    const row = (await ctx.rowsOf()).find((r) => r[1] === act.samples[0].barcode);
    expect(row?.[3] === `Son ${ctx.tag}: 4 g/l` && row[4] === '+' && row[2] === 'Suv 1 (Oshxona)', 'journal row', row);
    const s = await count('SITE_TESTS', ctx.num.name);
    expect(s.count === 2 && s.positive === 1, 'site report', s);
    expectOk(await ctx.sa.post(`/test-protocols/${p.id}/revoke`, { reason: 'Test yakuni' }), 'revoke');
    expect((await findings('&state=WITHDRAWN')).length === 2, 'withdrawn');
    expectOk(await ctx.sa.patch(`/lab-tests/${ctx.num.id}`, { isActive: false }), 'off');
    expectOk(await ctx.sa.patch(`/lab-tests/${ctx.test.id}`, { isActive: false }), 'off');
    expectOk(await ctx.sa.put(`/lab-microbiology/organisms/${ctx.org.id}`, { name: ctx.org.name, isActive: false }), 'off');
    const { id, ...journal } = ctx.journal;
    expectOk(await ctx.sa.put(`/lab-journals/${id}`, { ...journal, isActive: false }), 'off');
  }],
];

await runScenarios('lab-registers', scenarios, ctx);
