// Warehouse reports in the layout of the labs' workbooks: prices on receipts and sums in the yearly / monthly balance,
// the monthly report (usage per day, use per analysis), the staff sheet as analysis × month, approval blocks in Excel.
//   node test/smoke/warehouse-reports.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import ExcelJS from 'exceljs';
import { allServices, expect, expectOk, expectStatus, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const today = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10); // Asia/Tashkent

const book = async (res, label) => {
  expect(res.status === 200 && res.buffer.subarray(0, 2).toString() === 'PK', `${label}: HTTP ${res.status}`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(res.buffer);
  return wb;
};
const texts = (ws) => {
  const out = [];
  ws.eachRow((row) => row.eachCell((c) => out.push(String(c.value ?? ''))));
  return out;
};

const scenarios = [
  ['prices: only on receipts, never negative; shown on the movement', async () => {
    ctx.sa = await superAdmin();
    ctx.reg = await registrar();
    ctx.tag = uid();
    ctx.day = today();
    ctx.year = Number(ctx.day.slice(0, 4));
    ctx.month = Number(ctx.day.slice(5, 7));
    ctx.item = expectStatus(await ctx.sa.post('/reagents', { name: `Narxli agar ${ctx.tag}`, unit: 'kg' }), 201, 'reagent').data;
    const move = (body) => ctx.sa.post(`/reagents/${ctx.item.id}/movements`, body);
    expectStatus(await move({ type: 'IN', quantity: 1, unitPrice: -1 }), 400, 'negative price');
    expectStatus(await move({ type: 'IN', quantity: 1, unitPrice: 1.234 }), 400, 'more than 2 decimals');
    expectOk(await move({ type: 'IN', quantity: 1, unitPrice: 600000 }), 'receipt 1');
    expectOk(await move({ type: 'IN', quantity: 3, unitPrice: 620000 }), 'receipt 2');
    expectStatus(await move({ type: 'OUT', quantity: 0.5, unitPrice: 1 }), 400, 'price on OUT');
    const out = await move({ type: 'OUT', quantity: 0.5 });
    expect(out.status === 201 || out.status === 200, `OUT HTTP ${out.status}`, out.error);
    const list = expectOk(await ctx.sa.get(`/reagents/${ctx.item.id}/movements`), 'movements').data;
    const rows = list.items ?? list;
    expect(rows.some((m) => m.unitPrice === 620000) && rows.filter((m) => m.type === 'OUT').every((m) => m.unitPrice === null), 'unitPrice on receipts only', rows);
    const [audit] = await sql(`SELECT count(*)::int AS n FROM audit_logs WHERE entity = 'ReagentMovement' AND new_value->>'unitPrice' = '620000' AND created_at > now() - interval '2 minutes'`);
    expect(audit.n >= 1, 'price in the audit log');
  }],

  ['yearly balance: weighted average price and sums', async () => {
    const rep = expectOk(await ctx.sa.get(`/lab-control/reagents/balance?year=${ctx.year}`), 'balance').data;
    const row = rep.rows.find((r) => r.reagent.id === ctx.item.id);
    expect(row && row.price === 615000, 'price = (1×600000 + 3×620000) ÷ 4', row);
    expect(row.sums.received === 4 * 615000 && row.sums.used === 0.5 * 615000 && row.sums.closing === 3.5 * 615000, 'sums = quantity × price', row.sums);
    const wb = await book(await ctx.sa.raw(`/lab-control/reagents/balance/export?year=${ctx.year}`), 'yearly export');
    expect(['Yillik', 'Kirim', 'Chiqim'].every((n) => wb.getWorksheet(n)), 'sheets', wb.worksheets.map((w) => w.name));
    const yearly = texts(wb.getWorksheet('Yillik'));
    expect(yearly.includes('"Tasdiqlayman"') && yearly.includes('Soni') && yearly.includes('Summasi') && yearly.includes('Jami'), 'approval block, quantity/sum pairs, Jami', yearly.slice(0, 30));
    expect(yearly.some((t) => t.endsWith('mudiri: ____________________')), 'lab head signature');
  }],

  ['monthly report: per day, per analysis; permission and future month', async () => {
    expectStatus(await ctx.reg.get('/lab-control/reagents/balance/monthly'), 403, 'registrar');
    expectStatus(await ctx.sa.get(`/lab-control/reagents/balance/monthly?year=${ctx.year + 1}&month=1`), 400, 'future month');
    expectStatus(await ctx.sa.get(`/lab-control/reagents/balance/monthly?month=13`), 400, 'month 13');
    const rep = expectOk(await ctx.sa.get(`/lab-control/reagents/balance/monthly?year=${ctx.year}&month=${ctx.month}`), 'monthly').data;
    const days = new Date(Date.UTC(ctx.year, ctx.month, 0)).getUTCDate();
    const row = rep.rows.find((r) => r.reagent.id === ctx.item.id);
    expect(rep.days === days && row?.used.length === days, 'one column per day', { days: rep.days });
    expect(row.used[Number(ctx.day.slice(8, 10)) - 1] === 0.5 && row.receivedTotal === 4 && row.closing === 3.5 && row.price === 615000, 'today 0.5 used', row);
    expect(Array.isArray(rep.services), 'services list');

    // a control run on a normed service shows in the per-analysis use
    const services = await allServices(ctx.sa);
    ctx.svc = services[0];
    const norms = expectOk(await ctx.sa.get(`/lab-control/norms?serviceId=${ctx.svc.id}`), 'norms').data;
    ctx.keep = norms.map((n) => ({ reagentId: n.reagent.id, amount: n.amount, mediumLiters: n.mediumLiters ?? undefined, powderGramsPerLiter: n.powderGramsPerLiter ?? undefined }));
    expectOk(await ctx.sa.put(`/lab-control/norms/by-service/${ctx.svc.id}`, { items: [...ctx.keep.filter((n) => n.reagentId !== ctx.item.id), { reagentId: ctx.item.id, amount: 0.00084, mediumLiters: 0.03, powderGramsPerLiter: 28 }] }), 'medium norm');
    expectStatus(await ctx.sa.post('/lab-control/control-runs', { day: ctx.day, serviceId: ctx.svc.id, runs: 2 }), 201, 'control run');
    const again = expectOk(await ctx.sa.get(`/lab-control/reagents/balance/monthly?year=${ctx.year}&month=${ctx.month}`), 'monthly 2').data;
    const svc = again.services.find((s) => s.service.id === ctx.svc.id);
    const line = svc?.reagents.find((r) => r.reagent.id === ctx.item.id);
    expect(line && line.mediumLiters === 0.03 && line.powderGramsPerLiter === 28 && line.perTest === 0.00084, 'medium: 0.03 L × 28 g/L ÷ 1000 = 0.00084 kg', line);
    expect(line.used === Math.round(0.00084 * (svc.tests + svc.controls) * 1e6) / 1e6 && svc.controls >= 2, 'used = per test × (tests + controls)', svc);

    const wb = await book(await ctx.sa.raw(`/lab-control/reagents/balance/monthly/export?year=${ctx.year}&month=${ctx.month}`), 'monthly export');
    expect(['Oylik', 'Kunlik sarf', 'Tahlillar bo‘yicha'].every((n) => wb.getWorksheet(n)), 'sheets', wb.worksheets.map((w) => w.name));
    expect(texts(wb.getWorksheet('Kunlik sarf')).includes(`Narxli agar ${ctx.tag}`), 'daily sheet lists the item');
    expect(texts(wb.getWorksheet('Tahlillar bo‘yicha')).includes(ctx.svc.name), 'per-analysis sheet lists the service');
    const [audit] = await sql(`SELECT count(*)::int AS n FROM audit_logs WHERE entity = 'ReagentBalance' AND new_value->>'month' = $1 AND created_at > now() - interval '2 minutes'`, [String(ctx.month)]);
    expect(audit.n >= 1, 'monthly export audit-logged');
  }],

  ['staff sheet: analyses by month with tahlil / nazorat rows', async () => {
    const from = `${ctx.year}-01-01`;
    const rep = expectOk(await ctx.sa.get(`/lab-control/reagents/staff-usage?dateFrom=${from}&dateTo=${ctx.day}`), 'staff usage').data;
    expect(rep.months.length === ctx.month && rep.months[0] === `${ctx.year}-01`, 'months of the period', rep.months);
    const me = rep.staff.find((p) => p.services.some((s) => s.service.id === ctx.svc.id && s.byMonth.controls[ctx.month - 1] >= 2));
    const svc = me?.services.find((s) => s.service.id === ctx.svc.id);
    expect(svc && svc.byMonth.controls[ctx.month - 1] >= 2 && svc.byMonth.tests.reduce((a, b) => a + b, 0) === svc.tests, 'byMonth adds up', svc);
    const wb = await book(await ctx.sa.raw(`/lab-control/reagents/staff-usage/export?dateFrom=${from}&dateTo=${ctx.day}`), 'staff export');
    const sheet = wb.worksheets.find((w) => texts(w).includes(ctx.svc.name) && w.name !== 'Xodimlar');
    const t = texts(sheet);
    expect(t.includes('tahlil') && t.includes('nazorat') && t.includes('Jami K/A') && t.includes('Yanvar') && t.includes('"Tasdiqlayman"'), 'workbook staff layout', t.slice(0, 40));
  }],

  ['clean-up: norms back, test item off', async () => {
    expectOk(await ctx.sa.put(`/lab-control/norms/by-service/${ctx.svc.id}`, { items: ctx.keep }), 'norms restored');
    await sql(`UPDATE reagent_control_runs SET cancelled_at = now() WHERE service_id = $1 AND day = $2 AND cancelled_at IS NULL AND runs = 2`, [ctx.svc.id, ctx.day]);
    expectOk(await ctx.sa.patch(`/reagents/${ctx.item.id}`, { isActive: false }), 'deactivate');
  }],
];

await runScenarios('warehouse reports (workbook layout)', scenarios, ctx);
