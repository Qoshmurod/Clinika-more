// Reagent write-off for site samples: the lab services of a requirement set are copied to the protocol, counted by the
// norm deduction, the staff report and the analyzer check, and re-counted when changed after the deduction.
//   node test/smoke/site-sample-reagents.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { expect, expectOk, expectStatus, manager, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const isoDay = (offset) => {
  const d = new Date(Date.now() + 5 * 3600_000); // Asia/Tashkent
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const stock = async (r) => expectOk(await ctx.sa.get(`/reagents/${r.id}`), 'reagent').data.quantity;
const run = async (r, day = ctx.day) => (await sql(`SELECT tests, expected::float AS expected, deducted::float AS deducted FROM reagent_norm_runs WHERE reagent_id = $1 AND day = $2`, [r.id, day]))[0];
const put = (p, services, reason) => ctx.mgr.put(`/test-protocols/${p.id}/services`, { services, reason });
/** Moves the analyses of a protocol to a finished day, as if it had been started then. */
const backdate = (p, day) => sql(`UPDATE test_protocol_services SET day = $2 WHERE protocol_id = $1`, [p.id, day]);

const scenarios = [
  ['set-up: a staged service with norms, a requirement set, samples', async () => {
    ctx.sa = await superAdmin();
    ctx.mgr = await manager();
    ctx.reg = await registrar();
    ctx.day = isoDay(-3);
    const tag = uid();
    const [like] = await sql(`SELECT department_id FROM services ORDER BY created_at LIMIT 1`);
    const service = async (name) => expectStatus(await ctx.sa.post('/services', { name: `${name} ${tag}`, code: `${name.slice(0, 3)}${tag}`, departmentId: like.department_id, price: 1000, durationMinutes: 10 }), 201, name).data;
    ctx.svc = await service('Suv bakteriologiyasi');
    ctx.plain = await service('Boshqa xizmat');
    const reagent = async (name) => expectStatus(await ctx.sa.post('/reagents', { name: `${name} ${tag}`, unit: 'dona', initialQuantity: 100 }), 201, name).data;
    ctx.r1 = await reagent('Muhit A');
    ctx.r2 = await reagent('Muhit B');
    expectOk(
      await ctx.sa.put(`/lab-control/norms/by-service/${ctx.svc.id}`, { stages: ['Ekish', 'Tasdiqlash'], items: [{ reagentId: ctx.r1.id, amount: 2, stage: 1 }, { reagentId: ctx.r2.id, amount: 1, stage: 2 }] }),
      'norms',
    );
    await sql(`UPDATE reagent_norms SET created_at = now() - interval '10 days' WHERE service_id = $1`, [ctx.svc.id]);
    const test = expectStatus(await ctx.sa.post('/lab-tests', { code: `SSR${tag}`, name: `Ko‘rsatkich ${tag}` }), 201, 'indicator').data;
    ctx.body = { kind: 'WATER', name: `Suv ${tag}`, items: [{ testId: test.id }] };
    const act = expectStatus(
      await ctx.sa.post('/sampling-acts', {
        organization: `Test tashkilot ${tag}`,
        objectName: 'Quduq',
        sampledAt: ago(90),
        deliveredAt: ago(20),
        samplerName: 'Test Namunachi',
        samples: [1, 2, 3].map((n) => ({ kind: 'WATER', name: `Suv ${n}` })),
      }),
      201,
      'act',
    ).data;
    ctx.samples = act.samples;
  }],

  ['requirement set: linkable services, validation, left out = unchanged', async () => {
    const linkable = expectOk(await ctx.sa.get('/requirement-sets/services'), 'linkable').data;
    expect(linkable.find((s) => s.id === ctx.svc.id)?.stages.length === 2 && !linkable.some((s) => s.id === ctx.plain.id), 'only services with norms or an analyzer');
    expectStatus(await ctx.reg.get('/requirement-sets/services'), 403, 'registrar');
    const post = (services) => ctx.sa.post('/requirement-sets', { ...ctx.body, services });
    expectStatus(await post([{ serviceId: ctx.svc.id, quantity: 0 }]), 400, 'quantity 0');
    expectStatus(await post([{ serviceId: '00000000-0000-4000-8000-000000000000', quantity: 1 }]), 400, 'unknown service');
    ctx.set = expectStatus(await post([{ serviceId: ctx.svc.id, quantity: 2 }]), 201, 'set').data;
    expect(ctx.set.services[0]?.quantity === 2, 'stored', ctx.set);
    const same = expectOk(await ctx.sa.put(`/requirement-sets/${ctx.set.id}`, ctx.body), 'save without services').data;
    expect(same.services.length === 1, 'unchanged', same);
  }],

  ['a started protocol counts the services; the finished day is deducted once', async () => {
    const start = async (i) => expectStatus(await ctx.mgr.post('/test-protocols', { sampleId: ctx.samples[i].id, requirementSetId: ctx.set.id }), 201, 'start').data;
    [ctx.p1, ctx.p2, ctx.p3] = [await start(0), await start(1), await start(2)];
    const line = ctx.p1.services[0];
    expect(line.quantity === 2 && line.stage === null && line.day === isoDay(0) && line.stages.length === 2, 'copied', ctx.p1.services);
    expectStatus(await put(ctx.p2, [{ serviceId: ctx.svc.id, quantity: 2, stage: 3 }]), 400, 'stage 3 of 2');
    const p2 = expectOk(await put(ctx.p2, [{ serviceId: ctx.svc.id, quantity: 2, stage: 1 }]), 'stage 1, no reason needed yet').data;
    expect(p2.services[0].stage === 1, 'stage stored', p2.services);
    expectStatus(await ctx.reg.put(`/test-protocols/${ctx.p2.id}/services`, { services: [] }), 403, 'registrar');
    await backdate(ctx.p1, ctx.day);
    await backdate(ctx.p2, ctx.day);
    expectOk(await ctx.sa.post('/lab-control/norms/run'), 'deduct');
    expectOk(await ctx.sa.post('/lab-control/norms/run'), 'deduct again');
    const [a, b] = [await run(ctx.r1), await run(ctx.r2)];
    expect(a.tests === 4 && a.deducted === 8 && b.tests === 2 && b.deducted === 2, 'stage 1 for both samples, stage 2 for one', { a, b });
    expect((await stock(ctx.r1)) === 92 && (await stock(ctx.r2)) === 98, 'stock');
  }],

  ['a change after the deduction: reason, both ways, audit', async () => {
    const more = [{ serviceId: ctx.svc.id, quantity: 3 }];
    const res = await put(ctx.p1, more);
    expect(res.status === 400 && res.error.code === 'REASON_REQUIRED', 'reason', res.body);
    expect((await stock(ctx.r1)) === 92, 'nothing taken');
    expectOk(await put(ctx.p1, more, 'Tahlil takrorlandi'), 'three');
    expect((await stock(ctx.r1)) === 90 && (await stock(ctx.r2)) === 97, 'taken');
    expectOk(await put(ctx.p1, [{ serviceId: ctx.svc.id, quantity: 1 }], 'Xato kiritilgan'), 'one');
    expect((await stock(ctx.r1)) === 94 && (await stock(ctx.r2)) === 99, 'given back');
    expectOk(await put(ctx.p1, [{ serviceId: ctx.svc.id, quantity: 1 }]), 'the same list is no change');
    const [audit] = await sql(`SELECT count(*)::int AS n FROM audit_logs WHERE entity = 'TestProtocol' AND entity_id = $1 AND description LIKE 'Analyses of%'`, [ctx.p1.id]);
    expect(audit.n === 2, 'audit', audit);
    await backdate(ctx.p3, isoDay(-40));
    const old = await put(ctx.p3, more, 'juda eski');
    expect(old.status === 400 && old.error.code === 'TOO_OLD', 'too old', old.body);
  }],

  ['reports: per staff and analyzer', async () => {
    const usage = expectOk(await ctx.sa.get(`/lab-control/reagents/staff-usage?dateFrom=${ctx.day}&dateTo=${ctx.day}`), 'staff').data;
    const mine = usage.staff.flatMap((p) => p.services.map((s) => ({ user: p.user?.id, ...s }))).filter((s) => s.service.id === ctx.svc.id);
    const me = expectOk(await ctx.mgr.get('/auth/me'), 'me').data;
    expect(mine.length === 1 && mine[0].tests === 3 && mine[0].user === (me.user ?? me).id, 'who started the analysis', mine);
    expect(mine[0].reagents.find((r) => r.reagent.id === ctx.r2.id)?.tests === 1, 'stage in the report', mine[0].reagents);
    const device = expectStatus(await ctx.sa.post('/equipment', { name: `Analizator ${uid()}` }), 201, 'equipment').data;
    await sql(`INSERT INTO service_analyzers (equipment_id, service_id, runs) VALUES ($1, $2, 2)`, [device.id, ctx.svc.id]);
    try {
      expectOk(await ctx.sa.post(`/lab-control/analyzers/${device.id}/counts`, { day: ctx.day, readingStart: 0, readingEnd: 6 }), 'counter');
      const rows = expectOk(await ctx.sa.get(`/lab-control/analyzers/reconciliation?dateFrom=${ctx.day}&dateTo=${ctx.day}`), 'analyzers').data.rows;
      expect((rows.find((r) => r.equipmentId === device.id)?.registered ?? 0) === 6, 'site analyses are registered runs', rows);
    } finally {
      await sql(`DELETE FROM analyzer_counts WHERE equipment_id = $1`, [device.id]);
      await sql(`DELETE FROM equipment WHERE id = $1`, [device.id]);
    }
  }],

  ['a deleted draft gives its reagent back; an old one can be deleted', async () => {
    expectOk(await ctx.mgr.delete(`/test-protocols/${ctx.p1.id}`), 'delete');
    expect((await stock(ctx.r1)) === 96 && (await stock(ctx.r2)) === 100, 'only the second sample is left');
    expectOk(await ctx.mgr.delete(`/test-protocols/${ctx.p3.id}`), 'delete the old one');
    expect((await run(ctx.r1)).tests === 2, 'run', await run(ctx.r1));
  }],

  ['clean-up', async () => {
    expectOk(await ctx.sa.put(`/lab-control/norms/by-service/${ctx.svc.id}`, { items: [], stages: [] }), 'norms off');
    for (const r of [ctx.r1, ctx.r2]) expectOk(await ctx.sa.patch(`/reagents/${r.id}`, { isActive: false }), 'reagent off');
    expectOk(await ctx.sa.put(`/requirement-sets/${ctx.set.id}`, { ...ctx.body, isActive: false }), 'set off');
  }],
];

await runScenarios('site sample reagents', scenarios, ctx);
