// ELISA and PCR runs: setup, plate, controls, answers handed over to results, cancelling.
//   node test/smoke/lab-runs.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
// The limits below are made up for the test, they are not limits of any kit.
import { expect, expectOk, expectStatus, manager, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const today = new Date().toISOString().slice(0, 10);
const control = (position, controlCode, value) => ({ position, controlCode, value });
const outcomeOf = (run, position) => run.wells.find((w) => w.position === position);
const runUrl = () => `/lab-runs/${ctx.run.id}`;
const save = async (wells, extra = {}) => expectOk(await ctx.mgr.put(runUrl(), { day: today, kitLot: 'LOT-1', wells, ...extra }), 'save').data;
const start = async (assay) => (ctx.run = expectStatus(await ctx.mgr.post('/lab-runs', { assayId: assay.id, day: today, wells: [] }), 201, 'run').data);
const waiting = async (assay) => expectOk(await ctx.mgr.get(`/lab-runs/samples?assayId=${assay.id}`), 'waiting').data;
const report = async (id) => expectOk(await ctx.mgr.get(`/lab-reports/${id}`), 'report').data;
const valueOf = (r) => r.values.find((v) => v.testId === ctx.test.id);
const GOOD = [control('A1', 'K-', 0.08), control('B1', 'K-', 0.12), control('C1', 'K+', 1.5)];

const scenarios = [
  ['setup: numbers of the laboratory, checked', async () => {
    ctx.sa = await superAdmin();
    ctx.mgr = await manager();
    ctx.reg = await registrar();
    ctx.tag = uid();
    ctx.test = expectStatus(await ctx.sa.post('/lab-tests', { code: `VIR${ctx.tag}`, name: `Virus ${ctx.tag}`, resultType: 'OPTION', options: ['Manfiy', 'Musbat', 'Shubhali'], positiveAnswers: ['Musbat'] }), 201, 'test').data;
    ctx.elisa = {
      name: `IFA ${ctx.tag}`, testId: ctx.test.id, method: 'ELISA', instruction: 'Test yo‘riqnoma',
      controls: [{ code: 'K-', name: 'Manfiy nazorat', wells: 2, max: 0.2 }, { code: 'K+', name: 'Musbat nazorat', wells: 1, min: 0.8 }],
      cutoffControl: 'K-', cutoffFactor: 1, cutoffConstant: 0.3, greyFrom: 0.9, greyTo: 1.1, positiveAnswer: 'musbat', negativeAnswer: 'Manfiy',
    };
    expectStatus(await ctx.reg.get('/lab-runs'), 403, 'registrar');
    const rules = await ctx.sa.post('/lab-runs/assays', { ...ctx.elisa, cutoffControl: 'X' });
    expect(rules.status === 400 && rules.error.code === 'ASSAY_RULES', 'unknown control', rules.body);
    expectStatus(await ctx.sa.post('/lab-runs/assays', { ...ctx.elisa, positiveAnswer: 'Bor' }), 400, 'not an answer');
    expectStatus(await ctx.sa.post('/lab-runs/assays', { ...ctx.elisa, controls: [] }), 400, 'no controls');
    ctx.assay = expectStatus(await ctx.sa.post('/lab-runs/assays', ctx.elisa), 201, 'assay').data;
    expect(ctx.assay.rules.positiveAnswer === 'Musbat' && ctx.assay.rules.ctPositive === null && ctx.assay.test.id === ctx.test.id, 'assay', ctx.assay);
    const taken = await ctx.sa.post('/lab-runs/assays', { ...ctx.elisa, name: ctx.elisa.name.toUpperCase() });
    expect(taken.status === 409 && taken.error.code === 'NAME_TAKEN', 'taken', taken.body);

    const visits = await sql(
      `SELECT t.id, t.patient_id FROM queue_tickets t JOIN payments p ON p.id = t.payment_id AND p.deleted_at IS NULL
        WHERE p.status = 'PAID' AND NOT EXISTS (SELECT 1 FROM lab_reports r WHERE r.queue_ticket_id = t.id)
          AND NOT EXISTS (SELECT 1 FROM lab_samples s WHERE s.queue_ticket_id = t.id) ORDER BY t.created_at DESC LIMIT 3`,
    );
    expect(visits.length === 3, 'needs three paid visits (demo data)');
    ctx.samples = [];
    for (const v of visits) {
      const s = expectStatus(await ctx.sa.post('/lab-samples', { patientId: v.patient_id, queueTicketId: v.id, sampleType: 'Qon zardobi' }), 201, 'sample').data;
      ctx.samples.push(Array.isArray(s) ? s[0] : s);
    }
    ctx.first = expectStatus(await ctx.mgr.post('/lab-reports', { patientId: visits[0].patient_id, queueTicketId: visits[0].id, title: `Natija ${ctx.tag}`, testIds: [ctx.test.id] }), 201, 'report').data;
  }],

  ['a failed control gives no results', async () => {
    expect((await waiting(ctx.assay)).map((s) => s.barcode).join() === ctx.samples[0].barcode, 'only the sample with an empty row waits');
    const found = expectOk(await ctx.mgr.get(`/lab-runs/samples?assayId=${ctx.assay.id}&barcode=${ctx.samples[1].barcode.toLowerCase()}`), 'scan').data;
    expect(found[0]?.id === ctx.samples[1].id && found[0].patient, 'scan', found);
    await start(ctx.assay);
    expect((await waiting(ctx.assay)).length === 1, 'an empty run holds nothing');
    const plate = [control('A1', 'K-', 0.25), GOOD[1], GOOD[2], { position: 'D1', sampleId: ctx.samples[0].id, value: 1.2 }];
    expectStatus(await ctx.mgr.put(runUrl(), { day: today, wells: [...plate, { position: 'D1', sampleId: ctx.samples[1].id }] }), 400, 'well twice');
    expectStatus(await ctx.mgr.put(runUrl(), { day: today, wells: [{ position: 'I1', controlCode: 'K-' }] }), 400, 'no such well');
    expectStatus(await ctx.mgr.put(runUrl(), { day: today, wells: [control('A1', 'XX', 1)] }), 400, 'unknown control');
    expectStatus(await ctx.mgr.put(runUrl(), { day: '2099-01-01', wells: plate }), 400, 'future');
    let run = await save(plate);
    expect(run.problems[0]?.code === 'CONTROL_OUT' && run.problems[0].position === 'A1' && outcomeOf(run, 'D1').outcome === null, 'control out', run);
    expect((await waiting(ctx.assay)).length === 0, 'in an open run');
    run = expectOk(await ctx.mgr.post(`${runUrl()}/complete`), 'complete').data;
    expect(run.status === 'COMPLETED' && run.isValid === false && outcomeOf(run, 'D1').transferSkip === 'REPEAT', 'invalid run', run);
    expect(valueOf(await report(ctx.first.id)).valueText === null, 'nothing handed over');
    expect((await waiting(ctx.assay)).length === 1, 'waits again');
    const closed = await ctx.mgr.put(runUrl(), { day: today, wells: plate });
    expect(closed.status === 409 && closed.error.code === 'RUN_STATUS', 'closed', closed.body);
  }],

  ['answers reach the draft results', async () => {
    const act = expectStatus(await ctx.sa.post('/sampling-acts', { organization: `Test ${ctx.tag}`, objectName: 'Hovuz', sampledAt: new Date(Date.now() - 5_400_000).toISOString(), deliveredAt: new Date(Date.now() - 1_200_000).toISOString(), samplerName: 'Test Namunachi', samples: [{ kind: 'WATER', name: 'Suv' }] }), 201, 'act').data;
    await start(ctx.assay);
    const [a, b, c] = ctx.samples;
    const wells = [...GOOD, { position: 'D1', sampleId: a.id, value: 1.2 }, { position: 'E1', sampleId: b.id, value: 0.1 }, { position: 'F1', sampleId: c.id, value: 0.4 }, { position: 'G1', sampleId: act.samples[0].id }];
    let run = await save(wells);
    expect(run.cutoff === 0.4 && outcomeOf(run, 'D1').ratio === 3 && outcomeOf(run, 'F1').outcome === 'GREY', 'read', run);
    const open = await ctx.mgr.post(`${runUrl()}/complete`);
    expect(open.status === 400 && open.error.code === 'RUN_INCOMPLETE', 'G1 is not read', open.body);
    wells[6].value = 0.05;
    await save(wells, { kitExpiresOn: '2020-01-01' });
    run = expectOk(await ctx.mgr.post(`${runUrl()}/complete`), 'complete').data;
    expect(run.isValid && ['D1', 'E1', 'F1', 'G1'].map((p) => outcomeOf(run, p).transferSkip ?? 'OK').join() === 'OK,OK,REPEAT,SITE', 'handed over', run.wells);
    expect(outcomeOf(run, 'D1').reportId === ctx.first.id, 'the open draft is used', run.wells);
    const first = await report(ctx.first.id);
    expect(valueOf(first).valueText === 'Musbat' && first.runs[0]?.runNumber === run.runNumber && first.runs[0].answer === 'Musbat' && first.runs[0].kitLot === 'LOT-1', 'value', first);
    ctx.second = await report(outcomeOf(run, 'E1').reportId);
    expect(ctx.second.status === 'DRAFT' && valueOf(ctx.second).valueText === 'Manfiy', 'a new draft', ctx.second);
    const x = await ctx.sa.raw(`${runUrl()}/export`);
    expect(x.status === 200 && x.buffer.subarray(0, 2).toString() === 'PK', 'xlsx');
    expect(expectOk(await ctx.mgr.get(`/lab-runs?search=${b.barcode}`), 'search').data[0]?.positive === 1, 'found by barcode');
    ctx.valid = run;
  }],

  ['an existing value is never replaced, cancelling takes answers back', async () => {
    await start(ctx.assay);
    await save([...GOOD, { position: 'D1', sampleId: ctx.samples[0].id, value: 0.1 }]);
    const again = expectOk(await ctx.mgr.post(`${runUrl()}/complete`), 'complete').data;
    expect(outcomeOf(again, 'D1').transferSkip === 'HAS_VALUE' && valueOf(await report(ctx.first.id)).valueText === 'Musbat', 'kept', again.wells);

    expectOk(await ctx.mgr.post(`/lab-reports/${ctx.first.id}/submit`, {}), 'submit');
    const url = `/lab-runs/${ctx.valid.id}/cancel`;
    expectStatus(await ctx.sa.post(url, {}), 400, 'reason');
    const refused = await ctx.sa.post(url, { reason: 'Test xato' });
    expect(refused.status === 409 && refused.error.code === 'RUN_RESULTS_CLOSED', 'a sent result blocks it', refused.body);
    expect(valueOf(await report(ctx.second.id)).valueText === 'Manfiy', 'nothing changed by the refusal');
    expectOk(await ctx.sa.post(`/lab-reports/${ctx.first.id}/return`, { reason: 'Test qaytarish' }), 'return');
    const cancelled = expectOk(await ctx.sa.post(url, { reason: 'Test xato' }), 'cancel').data;
    expect(cancelled.status === 'CANCELLED' && cancelled.cancelReason === 'Test xato', 'cancelled', cancelled);
    const first = await report(ctx.first.id);
    expect(valueOf(first).valueText === null && !first.runs.length && valueOf(await report(ctx.second.id)).valueText === null, 'taken back', first);
  }],

  ['PCR: Ct, no signal and the internal control', async () => {
    const pcr = {
      name: `PZR ${ctx.tag}`, testId: ctx.test.id, method: 'PCR', ctPositive: 35, ctGrey: 38, internalControlMax: 33, positiveAnswer: 'Musbat', negativeAnswer: 'Manfiy', greyAnswer: 'Shubhali',
      controls: [{ code: 'NTC', name: 'Manfiy', wells: 1, detected: false }, { code: 'PC', name: 'Musbat', wells: 1, detected: true, max: 30 }],
    };
    expectStatus(await ctx.sa.post('/lab-runs/assays', { ...pcr, ctPositive: null }), 400, 'no Ct limit');
    const assay = expectStatus(await ctx.sa.post('/lab-runs/assays', pcr), 201, 'assay').data;
    await start(assay);
    const [a, b, c] = ctx.samples;
    await save([{ position: 'A1', controlCode: 'NTC', noSignal: true }, control('B1', 'PC', 24.5), { position: 'C1', sampleId: a.id, value: 28.1 }, { position: 'D1', sampleId: b.id, noSignal: true, internalControl: 27 }, { position: 'E1', sampleId: c.id, noSignal: true }]);
    const run = expectOk(await ctx.mgr.post(`${runUrl()}/complete`), 'complete').data;
    expect(['C1', 'D1', 'E1'].map((p) => outcomeOf(run, p).outcome).join() === 'POSITIVE,NEGATIVE,INVALID', 'outcomes', run.wells);
    expect(valueOf(await report(ctx.first.id)).valueText === 'Musbat', 'filled again');
    await start(assay);
    expectOk(await ctx.mgr.delete(runUrl()), 'delete a draft');
    expectStatus(await ctx.mgr.get(runUrl()), 404, 'gone');
    expectOk(await ctx.sa.put(`/lab-runs/assays/${assay.id}`, { ...pcr, isActive: false }), 'off');
    expectOk(await ctx.sa.put(`/lab-runs/assays/${ctx.assay.id}`, { ...ctx.elisa, isActive: false }), 'off');
    expectStatus(await ctx.mgr.post('/lab-runs', { assayId: assay.id, day: today, wells: [] }), 400, 'switched off');
    expectOk(await ctx.sa.patch(`/lab-tests/${ctx.test.id}`, { isActive: false }), 'off');
  }],
];

await runScenarios('lab-runs', scenarios, ctx);
