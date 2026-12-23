// The patient's previous result next to the new one, and the laboratory's limits for a warning.
//   node test/smoke/lab-delta.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { expect, expectOk, expectStatus, manager, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const start = async () => expectStatus(await ctx.mgr.post('/lab-reports', { patientId: ctx.patient.id, title: `Farq ${ctx.tag}`, testIds: [ctx.num.id, ctx.opt.id] }), 201, 'report').data;
const enter = async (id, num, opt) => expectOk(await ctx.mgr.put(`/lab-reports/${id}`, { values: [{ testId: ctx.num.id, value: num }, { testId: ctx.opt.id, value: opt }] }), 'enter').data;
const previous = (report, test) => report.values.find((v) => v.testId === test.id).previous;

const scenarios = [
  ['limits are the laboratory’s, nothing by default', async () => {
    ctx.sa = await superAdmin();
    ctx.mgr = await manager();
    ctx.tag = uid();
    [ctx.patient] = await sql('SELECT id FROM patients ORDER BY created_at LIMIT 1');
    ctx.num = expectStatus(await ctx.sa.post('/lab-tests', { code: `DN${ctx.tag}`, name: `Son ${ctx.tag}`, unit: 'u' }), 201, 'number').data;
    ctx.opt = expectStatus(await ctx.sa.post('/lab-tests', { code: `DO${ctx.tag}`, name: `Javob ${ctx.tag}`, resultType: 'OPTION', options: ['Manfiy', 'Musbat'] }), 201, 'option').data;
    expect(ctx.num.deltaPercent === null && ctx.num.deltaAbsolute === null && ctx.opt.deltaAnswer === false, 'no limits', ctx.num);
    expectStatus(await ctx.sa.patch(`/lab-tests/${ctx.num.id}`, { deltaPercent: 0 }), 400, 'zero');
    const r = await start();
    const saved = await enter(r.id, '10', 'Manfiy');
    expect(previous(saved, ctx.num) === null, 'no previous result');
    expectOk(await ctx.mgr.post(`/lab-reports/${r.id}/submit`), 'submit');
    expectOk(await ctx.sa.post(`/lab-reports/${r.id}/approve`), 'approve');
    ctx.first = r.id;
  }],

  ['previous value and limits in the next report', async () => {
    const r = await start();
    let p = previous(await enter(r.id, '15', 'Musbat'), ctx.num);
    expect(p.valueNumeric === 10 && p.reportId === ctx.first && p.limits === null, 'shown without limits', p);
    const num = expectOk(await ctx.sa.patch(`/lab-tests/${ctx.num.id}`, { deltaPercent: 20, deltaAbsolute: 3, deltaDays: 30 }), 'limits').data;
    expect(num.deltaPercent === 20 && num.deltaDays === 30, 'stored', num);
    expectOk(await ctx.sa.patch(`/lab-tests/${ctx.opt.id}`, { deltaAnswer: true }), 'answer');
    let view = expectOk(await ctx.sa.get(`/lab-reports/${r.id}`), 'view').data;
    p = previous(view, ctx.num);
    expect(p.limits.percent === 20 && p.limits.absolute === 3, 'limits', p);
    expect(previous(view, ctx.opt).valueText === 'Manfiy' && previous(view, ctx.opt).limits.answer, 'answer', view.values);
    expectOk(await ctx.sa.patch(`/lab-tests/${ctx.num.id}`, { unit: 'mu' }), 'unit');
    view = expectOk(await ctx.sa.get(`/lab-reports/${r.id}`), 'view').data;
    expect(previous(view, ctx.num).limits === null && previous(view, ctx.num).unit === 'u', 'another unit is not compared');
    expect(previous(expectOk(await ctx.sa.get(`/lab-reports/${ctx.first}`), 'first').data, ctx.num) === null, 'the first result has none');
    expectOk(await ctx.mgr.delete(`/lab-reports/${r.id}`), 'delete the draft');
  }],
];

await runScenarios('lab-delta', scenarios, ctx);
