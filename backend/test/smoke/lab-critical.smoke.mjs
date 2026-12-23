// Critical results: raised on save, who was told, acknowledgement by another person, correction.
//   node test/smoke/lab-critical.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { expect, expectOk, expectStatus, manager, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const list = async (query = '') => expectOk(await ctx.sa.get(`/lab-critical-alerts?search=${ctx.tag}${query}`), 'list').data;
const enter = async (k, na = '5') => expectOk(await ctx.mgr.put(`/lab-reports/${ctx.report.id}`, { values: [{ testId: ctx.k.id, value: k }, { testId: ctx.na.id, value: na }] }), 'enter').data;

const scenarios = [
  ['no limits, no alert', async () => {
    ctx.sa = await superAdmin();
    ctx.mgr = await manager();
    ctx.reg = await registrar();
    ctx.tag = uid();
    const test = async (code, ranges) => expectStatus(await ctx.sa.post('/lab-tests', { code: `${code}${ctx.tag}`, name: `${code} ${ctx.tag}`, unit: 'u', ranges }), 201, 'test').data;
    ctx.k = await test('KR', [{ low: 3, high: 5, criticalLow: 2, criticalHigh: 6 }]);
    ctx.na = await test('NL', [{ low: 3, high: 5 }]);
    const [patient] = await sql('SELECT id FROM patients ORDER BY created_at LIMIT 1');
    ctx.report = expectStatus(await ctx.mgr.post('/lab-reports', { patientId: patient.id, title: `Kritik ${ctx.tag}`, testIds: [ctx.k.id, ctx.na.id] }), 201, 'report').data;
    expect((await enter('5.5', '900')).critical === null, 'out of range only');
    expect((await list()).length === 0, 'nothing listed');
    expectStatus(await ctx.reg.get('/lab-critical-alerts'), 403, 'registrar');
  }],

  ['raised on save, told, acknowledged by another person', async () => {
    const before = expectOk(await ctx.sa.get('/lab-critical-alerts/open-count'), 'count').data.count;
    const report = await enter('6.4');
    expect(report.critical.state === 'OPEN' && report.critical.items.length === 1 && report.critical.items[0].limit === 6 && report.critical.items[0].flag === 'HH', 'raised', report.critical);
    expect(expectOk(await ctx.sa.get('/lab-critical-alerts/open-count'), 'count').data.count === before + 1, 'counted');
    const [a] = await list('&state=OPEN');
    ctx.url = `/lab-critical-alerts/${a.id}`;
    expect(a.labReportId === ctx.report.id && a.enteredBy, 'listed', a);
    expectStatus(await ctx.mgr.post(`${ctx.url}/informed`, { recipient: 'Navbatchi shifokor', notifiedAt: new Date(Date.now() + 3_600_000).toISOString() }), 400, 'future');
    const told = expectStatus(await ctx.mgr.post(`${ctx.url}/informed`, { recipient: 'Navbatchi shifokor', channel: 'Telefon', notifiedAt: new Date().toISOString() }), 201, 'informed').data;
    expect(told.state === 'OPEN' && told.events.some((e) => e.kind === 'INFORMED' && e.createdBy), 'told is not acknowledged', told);
    expectStatus(await ctx.mgr.post(`${ctx.url}/acknowledge`), 403, 'entered it');
    const done = expectStatus(await ctx.sa.post(`${ctx.url}/acknowledge`, { note: 'Qayta tekshiriladi' }), 201, 'acknowledge').data;
    expect(done.state === 'ACKNOWLEDGED' && done.events.at(-1).note === 'Qayta tekshiriladi', 'acknowledged', done);
    const x = await ctx.sa.raw(`/lab-critical-alerts/export?search=${ctx.tag}`);
    expect(x.status === 200 && x.buffer.subarray(0, 2).toString() === 'PK', 'xlsx');
  }],

  ['same value stays acknowledged, another opens it again, a correction withdraws it', async () => {
    expect((await enter('6.4')).critical.state === 'ACKNOWLEDGED', 'saved again');
    const again = await enter('1.5');
    expect(again.critical.state === 'OPEN' && again.critical.items[0].flag === 'LL' && again.critical.events.length >= 2, 'changed', again.critical);
    expect((await enter('4')).critical.state === 'WITHDRAWN', 'corrected');
    expectStatus(await ctx.sa.post(`${ctx.url}/acknowledge`), 409, 'withdrawn');
    expect((await enter('7')).critical.state === 'OPEN', 'critical again');
    expectOk(await ctx.mgr.delete(`/lab-reports/${ctx.report.id}`), 'delete the draft');
    const [a] = await list();
    expect(a.state === 'WITHDRAWN' && a.labReportId === null, 'kept after the draft is gone', a);
  }],
];

await runScenarios('lab-critical', scenarios, ctx);
