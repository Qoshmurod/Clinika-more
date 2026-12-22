// Sampling acts: samples taken at a site get barcodes, share the sample desk with patient samples, and print an act.
//   node test/smoke/sampling-acts.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { expect, expectOk, expectStatus, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const act = (over = {}) => ({
  organization: `Test tashkilot ${ctx.tag}`,
  objectName: 'Oshxona',
  sampledAt: ago(90),
  deliveredAt: ago(20),
  samplerName: 'Test Namunachi',
  samples: [
    { kind: 'WATER', name: 'Vodoprovod suvi', samplingPoint: '1-jo‘mrak', amount: '500 ml' },
    { kind: 'SWAB', name: 'Kesish taxtasi', note: 'yuvilgandan keyin' },
  ],
  ...over,
});

const scenarios = [
  ['create: barcodes, act number, order of samples', async () => {
    ctx.sa = await superAdmin();
    ctx.reg = await registrar();
    ctx.tag = uid();
    const a = expectStatus(await ctx.sa.post('/sampling-acts', act()), 201, 'create').data;
    expect(/^\d{4,}\/\d{4}$/.test(a.actNumber), 'act number', a.actNumber);
    expect(a.samples.length === 2 && a.samples[0].kind === 'WATER' && a.samples[1].note === 'yuvilgandan keyin', 'samples', a.samples);
    expect(new Set(a.samples.map((s) => s.barcode)).size === 2 && a.samples.every((s) => s.status === 'RECEIVED'), 'barcodes', a.samples);
    ctx.act = a;
    const b = expectStatus(await ctx.sa.post('/sampling-acts', act()), 201, 'second').data;
    expect(Number(b.actNumber.split('/')[0]) === Number(a.actNumber.split('/')[0]) + 1, 'consecutive numbers', [a.actNumber, b.actNumber]);
  }],

  ['validation and permissions', async () => {
    const bad = async (over, what) => expectStatus(await ctx.sa.post('/sampling-acts', act(over)), 400, what);
    await bad({ samples: [] }, 'no samples');
    await bad({ organization: '' }, 'no organization');
    await bad({ deliveredAt: ago(120) }, 'delivered before sampled');
    await bad({ deliveredAt: ago(-60) }, 'delivered in the future');
    await bad({ samples: [{ kind: 'BLOOD', name: 'x' }] }, 'unknown kind');
    await bad({ contractId: '00000000-0000-4000-8000-000000000000' }, 'unknown contract');
    expectStatus(await ctx.reg.post('/sampling-acts', act()), 403, 'registrar create');
    expectStatus(await ctx.reg.get(`/sampling-acts/${ctx.act.id}`), 403, 'registrar read');
  }],

  ['a contract gives the organization name', async () => {
    const orgs = expectOk(await ctx.sa.get('/sampling-acts/organizations'), 'organizations').data;
    if (!orgs.length) return;
    const a = expectStatus(await ctx.sa.post('/sampling-acts', act({ organization: null, contractId: orgs[0].contractId })), 201, 'create').data;
    expect(a.organization === orgs[0].organization && a.contract.id === orgs[0].contractId, 'organization', a);
  }],

  ['sample desk: list, scanner, statuses, rejection', async () => {
    const [water, swab] = ctx.act.samples;
    const found = expectOk(await ctx.sa.get(`/lab-samples/barcode/${water.barcode}`), 'scan').data;
    expect(found.patient === null && found.act.id === ctx.act.id && found.object.name === 'Vodoprovod suvi', 'scan', found);
    const byAct = expectOk(await ctx.sa.get(`/lab-samples?source=ACT&search=${encodeURIComponent(ctx.act.actNumber)}`), 'search').data;
    expect(byAct.length === 2, 'search by act number', byAct);
    const people = expectOk(await ctx.sa.get('/lab-samples?source=PATIENT&limit=100'), 'patients').data;
    expect(people.every((s) => s.patient), 'patient filter', people);
    expectOk(await ctx.sa.patch(`/lab-samples/${water.id}/status`, { status: 'IN_ANALYSIS' }), 'start');
    expectOk(await ctx.sa.patch(`/lab-samples/${swab.id}/status`, { status: 'REJECTED', reason: 'Idish ochiq' }), 'reject');
    const [row] = expectOk(await ctx.sa.get(`/sampling-acts?search=${encodeURIComponent(ctx.act.actNumber)}`), 'acts').data;
    expect(row.samples.total === 2 && row.samples.IN_ANALYSIS === 1 && row.samples.REJECTED === 1, 'counts', row);
  }],

  ['printouts: labels and act', async () => {
    const isPdf = (r) => r.status === 200 && r.buffer.subarray(0, 5).toString() === '%PDF-';
    expect(isPdf(await ctx.sa.raw(`/lab-samples/labels?ids=${ctx.act.samples.map((s) => s.id).join(',')}`)), 'labels');
    expect(isPdf(await ctx.sa.raw(`/sampling-acts/${ctx.act.id}/pdf`)), 'act pdf');
  }],

  ['the database refuses a sample with no source or two', async () => {
    const refused = async (query, params) => {
      try {
        await sql(query, params);
        return false;
      } catch (e) {
        return e.constraint === 'chk_lab_samples_source';
      }
    };
    const id = ctx.act.samples[0].id;
    expect(await refused(`UPDATE lab_samples SET sampling_act_id = NULL WHERE id = $1`, [id]), 'no source');
    expect(await refused(`UPDATE lab_samples SET patient_id = (SELECT id FROM patients LIMIT 1) WHERE id = $1`, [id]), 'two sources');
  }],
];

await runScenarios('sampling-acts', scenarios);
