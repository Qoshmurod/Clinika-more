// Disposal log: finished samples and cultures, second person, cancelled entries, tie to the sample status.
//   node test/smoke/lab-disposals.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { expect, expectOk, expectStatus, manager, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const entry = (items, over = {}) => ({ disposedAt: `${new Date().toISOString().slice(0, 16)}:00.000Z`, method: `Usul ${ctx.tag}`, conditions: '30 daqiqa', items, ...over });
const status = (s, body) => ctx.sa.patch(`/lab-samples/${s.id}/status`, body);
const candidates = async () => expectOk(await ctx.sa.get(`/lab-disposals/candidates?search=${ctx.type}`), 'candidates').data;
const setting = async (on) => expectOk(await ctx.sa.patch('/settings', { disposalNeedsConfirmation: on }), 'setting');

const scenarios = [
  ['only finished samples', async () => {
    ctx.sa = await superAdmin();
    ctx.mgr = await manager();
    ctx.reg = await registrar();
    ctx.tag = uid();
    ctx.type = `Qon${ctx.tag}`;
    await setting(false);
    const [patient] = await sql('SELECT id FROM patients ORDER BY created_at LIMIT 1');
    ctx.samples = expectStatus(await ctx.sa.post('/lab-samples', { patientId: patient.id, sampleType: ctx.type, count: 3 }), 201, 'samples').data;
    const [a, b] = ctx.samples;
    expect((await candidates()).length === 0, 'none is finished');
    expectStatus(await ctx.sa.post('/lab-disposals', entry([{ kind: 'SAMPLE', sampleId: a.id }])), 409, 'open sample');
    expectOk(await status(a, { status: 'READY' }), 'ready');
    expectOk(await status(b, { status: 'REJECTED', reason: 'Gemoliz' }), 'rejected');
    expect((await candidates()).length === 2, 'two finished');
    expect(!expectOk(await ctx.sa.get(`/lab-disposals/candidates?search=${ctx.type}&olderThanDays=1`), 'old').data.length, 'not a day old');
    expectStatus(await ctx.reg.post('/lab-disposals', entry([{ kind: 'OTHER', name: 'x' }])), 403, 'registrar');
  }],

  ['written down once, with its cultures', async () => {
    const [a] = ctx.samples;
    expectStatus(await ctx.sa.post('/lab-disposals', entry([{ kind: 'CULTURE', sampleId: a.id }])), 400, 'no name');
    expectStatus(await ctx.sa.post('/lab-disposals', entry([{ kind: 'SAMPLE', sampleId: a.id }, { kind: 'SAMPLE', sampleId: a.id }])), 400, 'twice');
    expectStatus(await ctx.sa.post('/lab-disposals', entry([{ kind: 'SAMPLE', sampleId: a.id }], { disposedAt: new Date(Date.now() + 3_600_000).toISOString() })), 400, 'future');
    expectStatus(await ctx.sa.post('/lab-disposals', entry([{ kind: 'SAMPLE', sampleId: a.id }], { disposedAt: '2020-01-01T00:00:00Z' })), 400, 'before it was received');
    const d = expectStatus(await ctx.sa.post('/lab-disposals', entry([{ kind: 'SAMPLE', sampleId: a.id }, { kind: 'CULTURE', sampleId: a.id, name: 'Kultura 1', quantity: '2 ta kosacha' }, { kind: 'OTHER', name: 'Ishlatilgan muhit' }])), 201, 'create').data;
    expect(d.state === 'DONE' && d.items.length === 3 && d.items[1].sample.barcode === a.barcode, 'done', d);
    expect((await candidates()).length === 1, 'off the list');
    expectStatus(await ctx.sa.post('/lab-disposals', entry([{ kind: 'SAMPLE', sampleId: a.id }])), 409, 'again');
    expect(expectOk(await ctx.sa.get(`/lab-samples/${a.id}`), 'sample').data.disposal?.number === d.number, 'shown on the sample');
    expectStatus(await status(a, { status: 'IN_ANALYSIS' }), 409, 'cannot be analysed again');
    expect(expectOk(await ctx.sa.get('/lab-disposals/options'), 'options').data.methods.some((m) => m.method === `Usul ${ctx.tag}` && m.conditions === '30 daqiqa'), 'method remembered');
    ctx.first = d;
  }],

  ['a second person and a cancelled entry', async () => {
    const [a, b] = ctx.samples;
    await setting(true);
    const d = expectStatus(await ctx.sa.post('/lab-disposals', entry([{ kind: 'SAMPLE', sampleId: b.id }], { performedBy: 'Sanitar' })), 201, 'create').data;
    await setting(false);
    expect(d.state === 'WAITING', 'waits', d);
    expectStatus(await ctx.sa.post(`/lab-disposals/${d.id}/confirm`), 403, 'own entry');
    const done = expectStatus(await ctx.mgr.post(`/lab-disposals/${d.id}/confirm`), 201, 'confirm').data;
    expect(done.state === 'DONE' && done.confirmedBy, 'confirmed', done);
    expectStatus(await ctx.mgr.post(`/lab-disposals/${d.id}/confirm`), 409, 'twice');
    const x = await ctx.sa.raw(`/lab-disposals/export?search=${ctx.tag}`);
    expect(x.status === 200 && x.buffer.subarray(0, 2).toString() === 'PK', 'xlsx');
    const cancelled = expectStatus(await ctx.sa.post(`/lab-disposals/${ctx.first.id}/cancel`, { reason: 'Boshqa namuna' }), 201, 'cancel').data;
    expect(cancelled.state === 'CANCELLED' && cancelled.items.length === 3, 'stays in the log', cancelled);
    expectOk(await status(a, { status: 'IN_ANALYSIS' }), 'free again');
    expect(expectOk(await ctx.sa.get(`/lab-disposals?search=${b.barcode}&state=DONE`), 'search').data.length === 1, 'found by barcode');
  }],
];

await runScenarios('lab-disposals', scenarios, ctx);
