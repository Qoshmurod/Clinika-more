// Test protocols of site samples: requirements, conformity, two-person approval, number, QR check, revoke.
//   node test/smoke/test-protocols.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { expect, expectOk, expectStatus, manager, registrar, request, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const isPdf = (r) => r.status === 200 && r.buffer.subarray(0, 5).toString() === '%PDF-';
const valueOf = (p, test) => p.values.find((v) => v.testId === test.id);
/** The limits here are made-up test data, not norms. */
const setBody = (over = {}) => ({
  kind: 'WATER',
  name: `Test talablar ${ctx.tag}`,
  objectDocument: 'Test hujjat',
  items: [
    { testId: ctx.num.id, low: 6, high: 9 },
    { testId: ctx.max.id, high: 0.05 },
    { testId: ctx.opt.id, text: 'Aniqlanmadi' },
    { testId: ctx.free.id },
  ],
  ...over,
});
const verifyCode = async (id) => (await sql('SELECT verify_code FROM test_protocols WHERE id = $1', [id]))[0].verify_code;

const scenarios = [
  ['set-up: indicators, requirement set, samples', async () => {
    ctx.sa = await superAdmin();
    ctx.mgr = await manager();
    ctx.reg = await registrar();
    ctx.tag = uid();
    const test = async (code, over) => expectStatus(await ctx.sa.post('/lab-tests', { code: `${code}${ctx.tag}`, name: `${code} ${ctx.tag}`, ...over }), 201, code).data;
    ctx.num = await test('NUM', { unit: 'birlik' });
    ctx.max = await test('MAX', { unit: 'mg/l' });
    ctx.opt = await test('OPT', { resultType: 'OPTION', options: ['Aniqlandi', 'Aniqlanmadi'] });
    ctx.free = await test('FREE', { resultType: 'TEXT' });
    ctx.set = expectStatus(await ctx.sa.post('/requirement-sets', setBody()), 201, 'set').data;
    expect(ctx.set.items.length === 4 && ctx.set.items[0].low === 6 && ctx.set.items[1].high === 0.05, 'set items', ctx.set);
    ctx.airSet = expectStatus(await ctx.sa.post('/requirement-sets', setBody({ kind: 'AIR' })), 201, 'air set').data;
    const act = expectStatus(
      await ctx.sa.post('/sampling-acts', {
        organization: `Test tashkilot ${ctx.tag}`,
        objectName: 'Oshxona',
        sampledAt: ago(90),
        deliveredAt: ago(20),
        samplerName: 'Test Namunachi',
        samples: [{ kind: 'WATER', name: 'Vodoprovod suvi' }, { kind: 'WATER', name: 'Quduq suvi' }, { kind: 'WATER', name: 'Rad etiladigan' }],
      }),
      201,
      'act',
    ).data;
    [ctx.s1, ctx.s2, ctx.s3] = act.samples;
    ctx.act = act;
  }],

  ['requirement set validation and permissions', async () => {
    const bad = async (over, what) => expectStatus(await ctx.sa.post('/requirement-sets', setBody(over)), 400, what);
    await bad({ items: [] }, 'no items');
    await bad({ items: [{ testId: ctx.num.id, low: 9, high: 6 }] }, 'low above high');
    await bad({ items: [{ testId: ctx.opt.id, text: 'Boshqa' }] }, 'not one of the answers');
    await bad({ items: [{ testId: ctx.num.id }, { testId: ctx.num.id }] }, 'the same indicator twice');
    expectStatus(await ctx.reg.get('/requirement-sets'), 403, 'registrar sets');
    expectStatus(await ctx.reg.get('/test-protocols'), 403, 'registrar protocols');
  }],

  ['start: waiting list, one protocol per sample, kind must match', async () => {
    const waiting = async () => expectOk(await ctx.mgr.get(`/test-protocols/waiting?search=${encodeURIComponent(ctx.act.actNumber)}`), 'waiting').data;
    expect((await waiting()).length === 3, 'three waiting');
    expectOk(await ctx.sa.patch(`/lab-samples/${ctx.s3.id}/status`, { status: 'REJECTED', reason: 'Idish ochiq' }), 'reject');
    const start = (sampleId, requirementSetId) => ctx.mgr.post('/test-protocols', { sampleId, requirementSetId });
    expectStatus(await start(ctx.s3.id, ctx.set.id), 409, 'rejected sample');
    expectStatus(await start(ctx.s1.id, ctx.airSet.id), 400, 'other kind');
    ctx.p = expectStatus(await start(ctx.s1.id, ctx.set.id), 201, 'start').data;
    expect(ctx.p.status === 'DRAFT' && ctx.p.protocolNumber === null && ctx.p.objectDocument === 'Test hujjat' && ctx.p.values.length === 4, 'draft', ctx.p);
    expectStatus(await start(ctx.s1.id, ctx.set.id), 409, 'second protocol');
    expect((await waiting()).map((s) => s.id).join() === ctx.s2.id, 'one left');
    expect(expectOk(await ctx.sa.get(`/lab-samples/${ctx.s1.id}`), 'sample').data.status === 'IN_ANALYSIS', 'analysis started');
    const rejected = await ctx.sa.patch(`/lab-samples/${ctx.s1.id}/status`, { status: 'REJECTED', reason: 'kech' });
    expect(rejected.status === 409 && rejected.error.code === 'SAMPLE_HAS_PROTOCOL', 'cannot reject now', rejected.body);
  }],

  ['a set edited later does not change a started protocol', async () => {
    expectOk(await ctx.sa.put(`/requirement-sets/${ctx.set.id}`, setBody({ items: [{ testId: ctx.num.id, low: 1, high: 2 }] })), 'edit set');
    const p = expectOk(await ctx.mgr.get(`/test-protocols/${ctx.p.id}`), 'read').data;
    expect(p.values.length === 4 && valueOf(p, ctx.num).high === 9, 'snapshot', p.values);
  }],

  ['values: conformity, detection limits, bad input', async () => {
    const save = (values, over = {}) => ctx.mgr.put(`/test-protocols/${ctx.p.id}`, { values: values.map(([t, value]) => ({ testId: t.id, value })), ...over });
    const p = expectOk(await save([[ctx.num, '9'], [ctx.max, '<0,01'], [ctx.opt, 'aniqlandi']]), 'save').data;
    expect(valueOf(p, ctx.num).conforms === true, 'the limit itself conforms', p.values);
    expect(valueOf(p, ctx.max).value === '< 0.01' && valueOf(p, ctx.max).conforms === true, 'below detection', p.values);
    expect(valueOf(p, ctx.opt).value === 'Aniqlandi' && valueOf(p, ctx.opt).conforms === false, 'option', p.values);
    expectStatus(await save([[ctx.num, 'ko‘p']]), 400, 'not a number');
    expectStatus(await save([[ctx.opt, 'balki']]), 400, 'not an option');
    expectStatus(await save([], { testedFrom: '2026-12-10', testedTo: '2026-12-01' }), 400, 'dates');
    const early = await ctx.mgr.post(`/test-protocols/${ctx.p.id}/submit`);
    expect(early.status === 400 && early.error.code === 'PROTOCOL_INCOMPLETE', 'one value missing', early.body);
    const q = expectOk(await save([[ctx.free, 'Rangsiz']], { testedFrom: '2026-12-01', testedTo: '2026-12-02', conditions: '22 °C' }), 'rest').data;
    expect(valueOf(q, ctx.free).conforms === null && valueOf(q, ctx.num).value === '9', 'no requirement, others kept', q.values);
    expect(isPdf(await ctx.mgr.raw(`/test-protocols/${ctx.p.id}/pdf`)), 'preview');
  }],

  ['two people: submit, return, approve', async () => {
    const url = `/test-protocols/${ctx.p.id}`;
    expectStatus(await ctx.sa.post(`${url}/approve`), 409, 'approve a draft');
    expectOk(await ctx.mgr.post(`${url}/submit`), 'submit');
    expectStatus(await ctx.mgr.put(url, { note: 'x' }), 409, 'edit after submit');
    const own = await ctx.mgr.post(`${url}/approve`);
    expect(own.status === 403 && own.error.code === 'SAME_PERSON', 'own approval', own.body);
    const returned = expectOk(await ctx.sa.post(`${url}/return`, { reason: 'Qayta tekshiring' }), 'return').data;
    expect(returned.status === 'DRAFT' && returned.returnReason === 'Qayta tekshiring', 'returned', returned);
    expectOk(await ctx.mgr.post(`${url}/submit`), 'submit again');
    const p = expectOk(await ctx.sa.post(`${url}/approve`), 'approve').data;
    expect(p.status === 'APPROVED' && /^\d{4,}\/\d{4}$/.test(p.protocolNumber) && p.revision === 1, 'approved', p);
    ctx.p = p;
    const [a, b] = await Promise.all([ctx.mgr.raw(`${url}/pdf`), ctx.mgr.raw(`${url}/pdf`)]);
    expect(isPdf(a) && a.buffer.equals(b.buffer), 'the stored document');
    expect(expectOk(await ctx.sa.get(`/lab-samples/${ctx.s1.id}`), 'sample').data.status === 'READY', 'sample ready');
    expectStatus(await ctx.sa.patch(`/lab-samples/${ctx.s1.id}/status`, { status: 'IN_ANALYSIS' }), 409, 'undo on the sample desk');
    const [row] = expectOk(await ctx.mgr.get(`/test-protocols?status=APPROVED&search=${encodeURIComponent(p.sample.barcode)}`), 'list').data;
    expect(row.id === p.id && row.failed === 1, 'list row', row);
  }],

  ['QR check without login; revoke cancels it and keeps the number', async () => {
    const url = `/test-protocols/${ctx.p.id}`;
    const code = await verifyCode(ctx.p.id);
    const check = (c) => request('GET', `/test-protocols/verify/${c}`);
    const seen = expectOk(await check(code), 'verify').data;
    expect(seen.protocolNumber === ctx.p.protocolNumber && !JSON.stringify(seen).includes('Rangsiz'), 'number, no values', seen);
    expectStatus(await check('0000000000000000'), 404, 'wrong code');
    expectStatus(await ctx.mgr.delete(url), 409, 'delete approved');
    expectOk(await ctx.sa.post(`${url}/revoke`, { reason: 'Xato topildi' }), 'revoke');
    expectStatus(await check(code), 404, 'old code');
    expectStatus(await ctx.mgr.delete(url), 409, 'delete numbered draft');
    expectOk(await ctx.mgr.post(`${url}/submit`), 'submit');
    const p = expectOk(await ctx.sa.post(`${url}/approve`), 'approve').data;
    expect(p.protocolNumber === ctx.p.protocolNumber && p.revision === 2, 'same number, revision 2', p);
    expectOk(await check(await verifyCode(p.id)), 'new code');
  }],

  ['a draft without a number can be deleted and the sample waits again', async () => {
    const p = expectStatus(await ctx.mgr.post('/test-protocols', { sampleId: ctx.s2.id, requirementSetId: ctx.set.id }), 201, 'start').data;
    expectOk(await ctx.mgr.delete(`/test-protocols/${p.id}`), 'delete');
    expect(expectOk(await ctx.mgr.get(`/test-protocols/waiting?search=${ctx.s2.barcode}`), 'waiting').data.length === 1, 'waits again');
    expectOk(await ctx.sa.get('/lab-reports/workload'), 'workload');
  }],
];

await runScenarios('test-protocols', scenarios);
