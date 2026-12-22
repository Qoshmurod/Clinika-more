// Warehouse expense logic (virology / bacteriology labs): write-off = norm × (tests + control runs), dry culture media
// (liters × g/L → kg), late control runs, permission checks, the yearly balance and its Excel export. Needs the demo
// seed and direct DB access (norm start days and test days are moved back with SQL):
//   node test/smoke/warehouse-norms.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { allServices, expect, expectOk, expectStatus, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const r3 = (n) => Math.round(n * 1000) / 1000;
const isoDay = (offset) => {
  const d = new Date(Date.now() + 5 * 3600_000); // Asia/Tashkent
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

const runsOf = async (reagentId) =>
  (await sql(`SELECT to_char(day, 'YYYY-MM-DD') AS day, tests, controls, expected::float8 AS expected, deducted::float8 AS deducted, shortfall::float8 AS shortfall FROM reagent_norm_runs WHERE reagent_id = $1 ORDER BY day`, [reagentId]));

/** Σ (deducted + shortfall) must equal the rounded Σ exact expected: no drift from 3-decimal rounding. */
const expectNoDrift = async (reagentId, label) => {
  const runs = await runsOf(reagentId);
  const exact = runs.reduce((s, r) => s + r.expected, 0);
  const accounted = runs.reduce((s, r) => s + r.deducted + r.shortfall, 0);
  expect(Math.abs(r3(exact) - r3(accounted)) < 1e-9, `${label}: accounted ${accounted} ≠ rounded expected ${r3(exact)}`, runs);
  return runs;
};

const scenarios = [
  ['set-up: reagents (kit, spirt, dry medium in kg) and a lab service', async () => {
    ctx.sa = await superAdmin();
    ctx.reg = await registrar();
    const services = await allServices(ctx.sa);
    expect(services.length > 0, 'no services');
    // a service with registered tests in the last days (demo data), or any service
    const [busy] = await sql(
      `SELECT qts.service_id FROM queue_ticket_services qts JOIN queue_tickets t ON t.id = qts.ticket_id
        WHERE t.status <> 'CANCELLED' AND t.queue_date BETWEEN $1 AND $2 GROUP BY qts.service_id ORDER BY count(*) DESC LIMIT 1`,
      [isoDay(-4), isoDay(-1)],
    );
    ctx.service = services.find((s) => s.id === busy?.service_id) ?? services[0];
    const make = async (name, unit, qty) => expectStatus(await ctx.sa.post('/reagents', { name: `${name} ${uid()}`, unit, initialQuantity: qty }), 201, `reagent ${name}`).data;
    ctx.kit = await make('IFA Anti-HCV', 'набор', 50);
    ctx.spirt = await make('Spirt', 'kg', 20);
    ctx.broth = await make('Laktozali bulyon Eykman', 'kg', 2);
    ctx.tube = await make('Probirka', 'dona', 100);
  }],

  ['norm validation: culture medium needs a g/kg stock unit, both fields, ≤ 6 decimals', async () => {
    const put = (items, api = ctx.sa) => api.put(`/lab-control/norms/by-service/${ctx.service.id}`, { items });
    expectStatus(await put([{ reagentId: ctx.tube.id, mediumLiters: 0.02, powderGramsPerLiter: 30 }]), 400, 'medium on dona');
    expectStatus(await put([{ reagentId: ctx.broth.id, mediumLiters: 0.02 }]), 400, 'medium without g/L');
    expectStatus(await put([{ reagentId: ctx.kit.id, amount: 0.0000001 }]), 400, 'too many decimals');
    expectStatus(await put([{ reagentId: ctx.kit.id }]), 400, 'no amount');
  }],

  ['norm edits need REAGENT_NORMS_MANAGE', async () => {
    expectStatus(await ctx.reg.put(`/lab-control/norms/by-service/${ctx.service.id}`, { items: [{ reagentId: ctx.kit.id, amount: 1 }] }), 403, 'registrar norms');
  }],

  ['set norms: kit 0.008, spirt 0.01 kg, Eijkman broth 0.035 l × 28.5 g/l', async () => {
    const before = expectOk(await ctx.sa.get(`/lab-control/norms?serviceId=${ctx.service.id}`), 'norms').data;
    ctx.keep = before.map((n) => ({ reagentId: n.reagent.id, amount: n.amount, mediumLiters: n.mediumLiters ?? undefined, powderGramsPerLiter: n.powderGramsPerLiter ?? undefined }));
    const items = [
      ...ctx.keep,
      { reagentId: ctx.kit.id, amount: 0.008 },
      { reagentId: ctx.spirt.id, amount: 0.01 },
      { reagentId: ctx.broth.id, mediumLiters: 0.035, powderGramsPerLiter: 28.5 },
    ];
    const res = expectOk(await ctx.sa.put(`/lab-control/norms/by-service/${ctx.service.id}`, { items }), 'set norms').data;
    const broth = res.find((n) => n.reagent.id === ctx.broth.id);
    expect(broth.amount === 0.000998 && broth.mediumLiters === 0.035 && broth.powderGramsPerLiter === 28.5, 'medium norm stored as kg per test', broth);
    const [audit] = await sql(`SELECT count(*)::int AS n FROM audit_logs WHERE entity = 'ReagentNorm' AND entity_id = $1`, [ctx.service.id]);
    expect(audit.n >= 1, 'norm change audit-logged');
    // the deduction starts the day after a norm appears: move the start back so recent days are deducted
    await sql(`UPDATE reagent_norms SET created_at = now() - interval '5 days' WHERE reagent_id = ANY($1::uuid[])`, [[ctx.kit.id, ctx.spirt.id, ctx.broth.id]]);
    ctx.day = isoDay(-3);
  }],

  ['control runs: permission, no future days, entered before the day is deducted', async () => {
    expectStatus(await ctx.reg.post('/lab-control/control-runs', { day: ctx.day, serviceId: ctx.service.id, runs: 2 }), 403, 'registrar control runs');
    expectStatus(await ctx.sa.post('/lab-control/control-runs', { day: isoDay(1), serviceId: ctx.service.id, runs: 2 }), 400, 'future day');
    expectStatus(await ctx.sa.post('/lab-control/control-runs', { day: ctx.day, serviceId: ctx.service.id, runs: 0 }), 400, 'zero runs');
    // clear runs of an earlier smoke run so the day is not deducted yet for the new reagents
    const created = expectStatus(await ctx.sa.post('/lab-control/control-runs', { day: ctx.day, serviceId: ctx.service.id, runs: 4, note: 'ELISA plate controls' }), 201, 'control runs').data;
    expect(created.runs === 4 && created.day === ctx.day, 'control run saved', created);
    ctx.run1 = created;
  }],

  ['deduction: (tests + controls) × norm, medium in kg, no rounding drift', async () => {
    expectOk(await ctx.sa.post('/lab-control/norms/run'), 'run');
    const kitRuns = await expectNoDrift(ctx.kit.id, 'kit');
    const day = kitRuns.find((r) => r.day === ctx.day);
    expect(day && day.controls >= 4, 'controls counted on the day', kitRuns);
    expect(Math.abs(day.expected - 0.008 * (day.tests + day.controls)) < 1e-6, 'kit expected = 0.008 × (tests + controls)', day);
    const brothRuns = await expectNoDrift(ctx.broth.id, 'broth');
    const b = brothRuns.find((r) => r.day === ctx.day);
    expect(Math.abs(b.expected - ((b.tests + b.controls) * 0.035 * 28.5) / 1000) < 1e-6, 'broth expected = n × 0.035 l × 28.5 g/l ÷ 1000', b);
    await expectNoDrift(ctx.spirt.id, 'spirt');
    const kit = expectOk(await ctx.sa.get(`/reagents/${ctx.kit.id}`), 'kit').data;
    const total = kitRuns.reduce((s, r) => s + r.deducted, 0);
    expect(r3(kit.quantity) === r3(50 - total), 'kit stock = 50 − deducted', { quantity: kit.quantity, total });
    ctx.kitStock = kit.quantity;
  }],

  ['a deducted day cannot be cancelled; a late control run is deducted at once', async () => {
    const cancel = await ctx.sa.post(`/lab-control/control-runs/${ctx.run1.id}/cancel`, { reason: 'mistake' });
    expectStatus(cancel, 409, 'cancel after deduction');
    expect(cancel.error?.code === 'ALREADY_DEDUCTED', 'ALREADY_DEDUCTED', cancel.body);
    const late = expectStatus(await ctx.sa.post('/lab-control/control-runs', { day: ctx.day, serviceId: ctx.service.id, runs: 10, note: 'late entry' }), 201, 'late run').data;
    expect(late.lateExtra !== null, 'late run settled at once', late);
    const runs = await expectNoDrift(ctx.kit.id, 'kit after late run');
    const day = runs.find((r) => r.day === ctx.day);
    expect(day.controls >= 14, 'late controls added to the day', day);
    const kit = expectOk(await ctx.sa.get(`/reagents/${ctx.kit.id}`), 'kit').data;
    expect(r3(ctx.kitStock - kit.quantity) === r3(0.008 * 10), 'late run took 10 × 0.008', { before: ctx.kitStock, after: kit.quantity });
    const [audit] = await sql(`SELECT count(*)::int AS n FROM audit_logs WHERE entity = 'ReagentControlRun' AND entity_id = $1`, [late.id]);
    expect(audit.n === 1, 'control run audit-logged');
  }],

  ['today’s run can be cancelled by its author, once, with a reason', async () => {
    const run = expectStatus(await ctx.sa.post('/lab-control/control-runs', { day: isoDay(0), serviceId: ctx.service.id, runs: 3 }), 201, 'today').data;
    expectStatus(await ctx.sa.post(`/lab-control/control-runs/${run.id}/cancel`, {}), 400, 'reason required');
    const done = expectOk(await ctx.sa.post(`/lab-control/control-runs/${run.id}/cancel`, { reason: 'wrong service' }), 'cancel').data;
    expect(done.cancelledAt && done.cancelReason === 'wrong service', 'cancelled', done);
    expectStatus(await ctx.sa.post(`/lab-control/control-runs/${run.id}/cancel`, { reason: 'again' }), 409, 'cancel twice');
    const list = expectOk(await ctx.sa.get(`/lab-control/control-runs?serviceId=${ctx.service.id}&dateFrom=${ctx.day}`), 'list').data;
    expect(list.some((r) => r.id === run.id) && list.some((r) => r.id === ctx.run1.id), 'listed', list.length);
  }],

  ['usage report counts control runs', async () => {
    const usage = expectOk(await ctx.sa.get(`/lab-control/reagents/usage?dateFrom=${ctx.day}&dateTo=${ctx.day}`), 'usage').data;
    const row = usage.rows.find((r) => r.reagent.id === ctx.kit.id);
    expect(row && row.controls >= 14, 'controls in usage', row);
  }],

  ['yearly balance closes on the real stock and exports to Excel', async () => {
    expectStatus(await ctx.reg.get('/lab-control/reagents/balance'), 403, 'registrar balance');
    expectStatus(await ctx.sa.get('/lab-control/reagents/balance?year=2999'), 400, 'future year');
    const year = Number(isoDay(0).slice(0, 4));
    const report = expectOk(await ctx.sa.get(`/lab-control/reagents/balance?year=${year}`), 'balance').data;
    for (const r of [ctx.kit, ctx.spirt, ctx.broth]) {
      const row = report.rows.find((x) => x.reagent.id === r.id);
      const stock = expectOk(await ctx.sa.get(`/reagents/${r.id}`), 'reagent').data.quantity;
      expect(row && row.received.length === 12 && row.used.length === 12, '12 monthly columns', row);
      expect(r3(row.closing) === r3(stock), `${r.name}: closing = stock`, { closing: row.closing, stock });
      expect(r3(row.opening + row.receivedTotal - row.usedTotal + row.inventoryDiff + row.otherAdjust) === r3(row.closing), 'balance formula', row);
    }
    const file = await ctx.sa.raw(`/lab-control/reagents/balance/export?year=${year}`);
    expect(file.status === 200, `export: HTTP ${file.status}`);
    expect((file.headers.get('content-type') ?? '').includes('spreadsheetml'), 'xlsx content type', file.headers.get('content-type'));
    expect(file.buffer.subarray(0, 2).toString() === 'PK', 'xlsx is a zip');
    const [audit] = await sql(`SELECT count(*)::int AS n FROM audit_logs WHERE entity = 'ReagentBalance' AND created_at > now() - interval '5 minutes'`);
    expect(audit.n >= 1, 'export audit-logged');
  }],

  ['clean-up: restore the service norms, deactivate the smoke reagents', async () => {
    expectOk(await ctx.sa.put(`/lab-control/norms/by-service/${ctx.service.id}`, { items: ctx.keep }), 'restore norms');
    for (const r of [ctx.kit, ctx.spirt, ctx.broth, ctx.tube]) expectOk(await ctx.sa.patch(`/reagents/${r.id}`, { isActive: false }), 'deactivate');
  }],
];

await runScenarios('Warehouse norms smoke', scenarios, ctx);
