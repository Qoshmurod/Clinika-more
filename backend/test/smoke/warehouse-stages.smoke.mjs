// Analysis stages: norm lines belong to a stage, the lab marks the stage a result came out at, and the deduction
// counts only the stages done. A mark changed after the day was deducted takes or gives back the difference at once.
//   node test/smoke/warehouse-stages.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { allServices, expect, expectOk, expectStatus, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const r3 = (n) => Math.round(n * 1000) / 1000;
const isoDay = (offset) => {
  const d = new Date(Date.now() + 5 * 3600_000); // Asia/Tashkent
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const stock = async (r) => expectOk(await ctx.sa.get(`/reagents/${r.id}`), 'reagent').data.quantity;
const run = async (r) => (await sql(`SELECT tests, controls, expected::float AS expected, deducted::float AS deducted, shortfall::float AS shortfall FROM reagent_norm_runs WHERE reagent_id = $1 AND day = $2`, [r.id, ctx.day]))[0];

const scenarios = [
  ['set-up: a service with registered tests, three stage reagents', async () => {
    ctx.sa = await superAdmin();
    ctx.start = (await sql(`SELECT now() AS t`))[0].t;
    ctx.reg = await registrar();
    const services = await allServices(ctx.sa);
    // a day 2..6 days back with the most registered lines of one service
    const [busy] = await sql(
      `SELECT qts.service_id, to_char(t.queue_date, 'YYYY-MM-DD') AS day, count(*)::int AS n
         FROM queue_ticket_services qts JOIN queue_tickets t ON t.id = qts.ticket_id
         JOIN services s ON s.id = qts.service_id AND s.is_active
        WHERE t.status <> 'CANCELLED' AND t.queue_date BETWEEN $1 AND $2
          AND NOT EXISTS (SELECT 1 FROM reagent_norm_stages st WHERE st.service_id = qts.service_id)
        GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 1`,
      [isoDay(-6), isoDay(-2)],
    );
    expect(busy, 'needs registered tests in the last days (demo data)');
    ctx.service = services.find((s) => s.id === busy.service_id);
    ctx.day = busy.day;
    ctx.other = services.find((s) => s.id !== ctx.service.id);
    const make = async (name) => expectStatus(await ctx.sa.post('/reagents', { name: `${name} ${uid()}`, unit: 'dona', initialQuantity: 1000 }), 201, name).data;
    ctx.r1 = await make('Peptonli suv');
    ctx.r2 = await make('SS agar');
    ctx.r3 = await make('Kligler');
    ctx.keep = expectOk(await ctx.sa.get(`/lab-control/norms?serviceId=${ctx.service.id}`), 'norms').data.map((n) => ({ reagentId: n.reagent.id, amount: n.amount, mediumLiters: n.mediumLiters ?? undefined, powderGramsPerLiter: n.powderGramsPerLiter ?? undefined }));
  }],

  ['stages: validation, permission, audit', async () => {
    const put = (body, api = ctx.sa) => api.put(`/lab-control/norms/by-service/${ctx.service.id}`, body);
    const items = [...ctx.keep, { reagentId: ctx.r1.id, amount: 1, stage: 1 }, { reagentId: ctx.r2.id, amount: 1, stage: 2 }, { reagentId: ctx.r3.id, amount: 1, stage: 3 }];
    expectStatus(await put({ items, stages: ['Boyitish', 'Ekish'] }), 400, 'stage 3 of 2');
    expectStatus(await put({ items, stages: ['Boyitish', 'Ekish', 'Tasdiqlash'] }, ctx.reg), 403, 'registrar');
    const saved = expectOk(await put({ items, stages: ['Boyitish', 'Ekish', 'Tasdiqlash'] }), 'stages').data;
    expect(saved.find((n) => n.reagent.id === ctx.r3.id)?.stage === 3, 'stage stored', saved);
    const stages = expectOk(await ctx.sa.get(`/lab-control/norms/by-service/${ctx.service.id}/stages`), 'stages').data;
    expect(stages.map((s) => s.name).join(',') === 'Boyitish,Ekish,Tasdiqlash', 'stage names', stages);
    // keeping a line without `stage` keeps its stage
    expectOk(await put({ items: items.map((i) => ({ ...i, stage: undefined })) }), 'keep stages');
    const again = expectOk(await ctx.sa.get(`/lab-control/norms?serviceId=${ctx.service.id}`), 'norms').data;
    expect(again.find((n) => n.reagent.id === ctx.r2.id)?.stage === 2, 'stage kept', again);
    await sql(`UPDATE reagent_norms SET created_at = now() - interval '10 days' WHERE reagent_id = ANY($1::uuid[])`, [[ctx.r1.id, ctx.r2.id, ctx.r3.id]]);
  }],

  ['marks before the deduction: only the stages done are deducted', async () => {
    expectStatus(await ctx.reg.get(`/lab-control/stage-stops?day=${ctx.day}`), 403, 'registrar list');
    const list = expectOk(await ctx.sa.get(`/lab-control/stage-stops?day=${ctx.day}&serviceId=${ctx.service.id}`), 'list').data;
    expect(list.services[0]?.stages.length === 3 && list.lines.length >= 1, 'lines of the day', list);
    ctx.lines = list.lines;
    ctx.total = list.lines.reduce((s, l) => s + l.quantity, 0);
    ctx.first = list.lines[0];
    expectStatus(await ctx.sa.put(`/lab-control/stage-stops/${ctx.first.id}`, { stage: 4 }), 400, 'stage 4 of 3');
    expectOk(await ctx.sa.put(`/lab-control/stage-stops/${ctx.first.id}`, { stage: 1 }), 'mark stage 1');
    expectOk(await ctx.sa.post('/lab-control/norms/run'), 'deduction');
    const [a, b, c] = [await run(ctx.r1), await run(ctx.r2), await run(ctx.r3)];
    const q = ctx.first.quantity;
    expect(a && a.tests === ctx.total && b.tests === ctx.total - q && c.tests === ctx.total - q, 'stage 1 for all, later stages without the marked test', { a, b, c, total: ctx.total, q });
    const [all] = await sql(`SELECT coalesce(sum(deducted), 0)::float AS d FROM reagent_norm_runs WHERE reagent_id = $1`, [ctx.r2.id]);
    expect(r3(1000 - (await stock(ctx.r2))) === r3(all.d), 'stock follows the deduction', all);
  }],

  ['after the deduction: a change needs a reason; more stages take, fewer give back', async () => {
    const before2 = await stock(ctx.r2);
    const res = await ctx.sa.put(`/lab-control/stage-stops/${ctx.first.id}`, { stage: 3 });
    expectStatus(res, 400, 'no reason');
    expect(res.error?.code === 'REASON_REQUIRED', 'REASON_REQUIRED', res.body);
    expectOk(await ctx.sa.put(`/lab-control/stage-stops/${ctx.first.id}`, { stage: 3, reason: 'tasdiqlash kerak bo‘ldi' }), 'stage 3');
    const q = ctx.first.quantity;
    expect(r3(before2 - (await stock(ctx.r2))) === r3(q), 'stage 2 reagent taken for the test', { before2 });
    expect((await run(ctx.r3)).tests === ctx.total, 'stage 3 counts the test again');

    const before3 = await stock(ctx.r3);
    expectOk(await ctx.sa.put(`/lab-control/stage-stops/${ctx.first.id}`, { stage: 1, reason: 'natija 1-bosqichda chiqqan' }), 'back to stage 1');
    expect(r3((await stock(ctx.r3)) - before3) === r3(q), 'stage 3 reagent given back to stock');
    const [back] = await sql(`SELECT count(*)::int AS n FROM reagent_movements WHERE reagent_id = $1 AND type = 'IN' AND source = 'NORM'`, [ctx.r3.id]);
    expect(back.n === 1, 'one NORM give-back movement');
    const rr = await run(ctx.r3);
    expect(rr.tests === ctx.total - q && r3(rr.deducted) === r3(rr.expected), 'run matches again', rr);
    const [audit] = await sql(`SELECT count(*)::int AS n FROM audit_logs WHERE entity = 'LabStageStop' AND entity_id = $1 AND created_at >= $2`, [ctx.first.id, ctx.start]);
    expect(audit.n === 3, 'every mark audit-logged', audit);
    const year = Number(ctx.day.slice(0, 4));
    const bal = expectOk(await ctx.sa.get(`/lab-control/reagents/balance?year=${year}`), 'balance').data.rows.find((r) => r.reagent.id === ctx.r3.id);
    const [net] = await sql(`SELECT coalesce(sum(deducted), 0)::float AS d FROM reagent_norm_runs WHERE reagent_id = $1`, [ctx.r3.id]);
    expect(bal && bal.receivedTotal === 1000 && r3(bal.normUsed) === r3(net.d), 'give-back lowers usage, not receipts', { bal, net });
  }],

  ['clear needs a reason; a service without stages cannot be marked', async () => {
    expectStatus(await ctx.sa.post(`/lab-control/stage-stops/${ctx.first.id}/clear`, {}), 400, 'clear without reason');
    expectOk(await ctx.sa.post(`/lab-control/stage-stops/${ctx.first.id}/clear`, { reason: 'xato belgilangan' }), 'clear');
    expect((await run(ctx.r3)).tests === ctx.total, 'all stages again');
    const [plain] = await sql(
      `SELECT qts.id FROM queue_ticket_services qts JOIN queue_tickets t ON t.id = qts.ticket_id
        WHERE t.status <> 'CANCELLED' AND qts.service_id <> $1 AND t.queue_date = $2
          AND NOT EXISTS (SELECT 1 FROM reagent_norm_stages st WHERE st.service_id = qts.service_id) LIMIT 1`,
      [ctx.service.id, ctx.day],
    );
    if (plain) {
      const res = await ctx.sa.put(`/lab-control/stage-stops/${plain.id}`, { stage: 1 });
      expect(res.status === 400 && res.error?.code === 'NO_STAGES', 'NO_STAGES', res.body);
    }
  }],

  ['clean-up: norms and stages back, smoke reagents off', async () => {
    expectOk(await ctx.sa.put(`/lab-control/norms/by-service/${ctx.service.id}`, { items: ctx.keep, stages: [] }), 'restore norms');
    for (const r of [ctx.r1, ctx.r2, ctx.r3]) expectOk(await ctx.sa.patch(`/reagents/${r.id}`, { isActive: false }), 'deactivate');
  }],
];

await runScenarios('analysis stages', scenarios, ctx);
