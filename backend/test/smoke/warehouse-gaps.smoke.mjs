// Warehouse phase 2: norm import from a lab workbook (preview changes nothing, apply is audit-logged), the per-staff
// usage report and its Excel, reagent batches with expiry dates (FEFO, expired write-off, expiring list).
//   node test/smoke/warehouse-gaps.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { formData, MIME, xlsxSheetsFile } from './fixtures.mjs';
import { allServices, expect, expectOk, expectStatus, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const r6 = (n) => Math.round(n * 1e6) / 1e6;
const isoDay = (offset) => {
  const d = new Date(Date.now() + 5 * 3600_000); // Asia/Tashkent
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

const W = (cells, width = 9) => Array.from({ length: width }, (_, i) => cells[i] ?? '');

const scenarios = [
  ['set-up: two services and reagents named like the workbook', async () => {
    ctx.sa = await superAdmin();
    ctx.reg = await registrar();
    const services = await allServices(ctx.sa);
    expect(services.length >= 2, 'need two services');
    ctx.tag = uid();
    ctx.s1 = services[0];
    ctx.s2 = services[1];
    const make = async (name, unit, qty) => expectStatus(await ctx.sa.post('/reagents', { name, unit, initialQuantity: qty }), 201, `reagent ${name}`).data;
    ctx.kit = await make(`Тест-набор ${ctx.tag}`, 'набор', 10);
    ctx.cotton = await make(`Вата ${ctx.tag}`, 'kg', 5);
    ctx.agar = await make(`Агар сабуро ${ctx.tag}`, 'kg', 1);
    const keep = async (s) => expectOk(await ctx.sa.get(`/lab-control/norms?serviceId=${s.id}`), 'norms').data.map((n) => ({ reagentId: n.reagent.id, amount: n.amount, mediumLiters: n.mediumLiters ?? undefined, powderGramsPerLiter: n.powderGramsPerLiter ?? undefined }));
    ctx.keep1 = await keep(ctx.s1);
    ctx.keep2 = await keep(ctx.s2);
    ctx.file = xlsxSheetsFile({
      'материал сарфи меъёри': [
        W({ 0: '№', 1: 'Наименования исследовании', 5: 'Прямые затраты на материалы' }),
        W({ 5: 'Перечень', 6: 'Ед. измер.', 7: 'Количество (гр,мл, раз,шт)' }),
        W({ 0: '1', 1: ctx.s1.name, 5: `Тест-набор ${ctx.tag}`, 6: 'набор', 7: '0,008' }),
        W({ 5: `Вата ${ctx.tag}`, 6: 'кг.', 7: '0.001' }),
        W({ 5: 'Итого' }),
      ],
      Ян: [
        W({ 0: '№', 1: 'Ср. номлари', 2: '1 Анализ расходи литр', 3: 'Анализ сони', 4: 'Расход жами мл', 5: '1000мл сувдаги сўхой препарат' }),
        W({ 0: ctx.s2.name }),
        W({ 0: '1', 1: `Агар сабуро ${ctx.tag}`, 2: '0.08', 3: '0', 4: '0', 5: '65' }),
      ],
    });
  }],

  ['import preview: permission, file type, suggestions; changes nothing', async () => {
    const form = () => formData({}, { file: { data: ctx.file, type: MIME.xlsx, name: 'norms.xlsx' } });
    expectStatus(await ctx.reg.upload('/lab-control/norms/import/preview', form()), 403, 'registrar preview');
    expectStatus(await ctx.sa.upload('/lab-control/norms/import/preview', formData({}, { file: { data: Buffer.from('a,b\n1,2'), type: MIME.csv, name: 'n.csv' } })), 400, 'csv rejected');
    const before = await sql(`SELECT count(*)::int AS n FROM reagent_norms`);
    const p = expectOk(await ctx.sa.upload('/lab-control/norms/import/preview', form()), 'preview').data;
    expect(/^[0-9a-f]{64}$/.test(p.sha256) && p.fileName === 'norms.xlsx', 'file identity', p);
    const std = p.blocks.find((b) => b.kind === 'standard' && b.title === ctx.s1.name);
    const med = p.blocks.find((b) => b.kind === 'medium' && b.title === ctx.s2.name);
    expect(std && std.service?.id === ctx.s1.id, 'standard block matched to the service', std);
    expect(std.lines.find((l) => l.reagent?.id === ctx.kit.id)?.perTest === 0.008, 'kit 0.008 matched', std.lines);
    const agar = med?.lines[0];
    expect(agar && agar.reagent?.id === ctx.agar.id && agar.perTest === r6((0.08 * 65) / 1000), 'medium: liters × g/L ÷ 1000 (kg)', agar);
    const after = await sql(`SELECT count(*)::int AS n FROM reagent_norms`);
    expect(before[0].n === after[0].n, 'preview wrote nothing');
    ctx.preview = p;
  }],

  ['import apply: one transaction, audit-logged; merge keeps other norms', async () => {
    const body = (s1Items) => ({
      fileName: ctx.preview.fileName,
      sha256: ctx.preview.sha256,
      services: [
        { serviceId: ctx.s1.id, mode: 'merge', items: s1Items },
        { serviceId: ctx.s2.id, mode: 'merge', items: [{ reagentId: ctx.agar.id, mediumLiters: 0.08, powderGramsPerLiter: 65 }] },
      ],
    });
    expectStatus(await ctx.reg.post('/lab-control/norms/import/apply', body([{ reagentId: ctx.kit.id, amount: 0.008 }])), 403, 'registrar apply');
    // a bad line rolls back the whole import
    expectStatus(await ctx.sa.post('/lab-control/norms/import/apply', body([{ reagentId: ctx.kit.id, mediumLiters: 0.1, powderGramsPerLiter: 10 }])), 400, 'medium on набор');
    const none = await sql(`SELECT count(*)::int AS n FROM reagent_norms WHERE reagent_id = $1`, [ctx.agar.id]);
    expect(none[0].n === 0, 'nothing written after a failed import');
    const res = expectOk(await ctx.sa.post('/lab-control/norms/import/apply', body([{ reagentId: ctx.kit.id, amount: 0.008 }, { reagentId: ctx.cotton.id, amount: 0.001 }])), 'apply').data;
    expect(res.services === 2 && res.norms === 3, 'counts', res);
    const n1 = expectOk(await ctx.sa.get(`/lab-control/norms?serviceId=${ctx.s1.id}`), 'norms').data;
    expect(n1.length === ctx.keep1.filter((k) => ![ctx.kit.id, ctx.cotton.id].includes(k.reagentId)).length + 2, 'merge kept the old norms', n1.length);
    const [imp] = await sql(`SELECT count(*)::int AS n FROM audit_logs WHERE entity = 'ReagentNorm' AND action = 'IMPORT' AND new_value->>'sha256' = $1`, [ctx.preview.sha256]);
    const [per] = await sql(`SELECT count(*)::int AS n FROM audit_logs WHERE entity = 'ReagentNorm' AND entity_id = ANY($1::text[]) AND created_at > now() - interval '2 minutes'`, [[ctx.s1.id, ctx.s2.id]]);
    expect(imp.n === 1 && per.n >= 2, 'import + per-service audit', { imp, per });
  }],

  ['staff usage: analyses × norm per person, Excel export audit-logged', async () => {
    expectStatus(await ctx.reg.get('/lab-control/reagents/staff-usage'), 403, 'registrar staff usage');
    expectStatus(await ctx.sa.get('/lab-control/reagents/staff-usage?dateFrom=2025-01-01&dateTo=2026-12-31'), 400, 'more than a year');
    ctx.day = isoDay(0);
    expectStatus(await ctx.sa.post('/lab-control/control-runs', { day: ctx.day, serviceId: ctx.s1.id, runs: 5 }), 201, 'control run');
    const rep = expectOk(await ctx.sa.get(`/lab-control/reagents/staff-usage?dateFrom=${ctx.day}&dateTo=${ctx.day}`), 'staff usage').data;
    const me = rep.staff.find((p) => p.user?.id === ctx.sa.userId) ?? rep.staff.find((p) => p.controls >= 5);
    const svc = me?.services.find((s) => s.service.id === ctx.s1.id);
    const kit = svc?.reagents.find((r) => r.reagent.id === ctx.kit.id);
    expect(kit && kit.perTest === 0.008 && kit.used === r6(0.008 * (svc.tests + svc.controls)), 'used = norm × (tests + controls)', svc);
    const file = await ctx.sa.raw(`/lab-control/reagents/staff-usage/export?dateFrom=${ctx.day}&dateTo=${ctx.day}`);
    expect(file.status === 200 && file.buffer.subarray(0, 2).toString() === 'PK', `export HTTP ${file.status}`);
    const [audit] = await sql(`SELECT count(*)::int AS n FROM audit_logs WHERE entity = 'StaffReagentUsage' AND created_at > now() - interval '2 minutes'`);
    expect(audit.n >= 1, 'export audit-logged');
  }],

  ['batches: IN with expiry records a lot; expired or lot without date is refused', async () => {
    const move = (body, id = ctx.cotton.id) => ctx.sa.post(`/reagents/${id}/movements`, body);
    expectStatus(await move({ type: 'IN', quantity: 1, expiresOn: isoDay(-1) }), 400, 'expired on receipt');
    expectStatus(await move({ type: 'IN', quantity: 1, lotNumber: 'L-1' }), 400, 'lot without date');
    expectStatus(await move({ type: 'OUT', quantity: 1, expiresOn: isoDay(10) }), 400, 'date on OUT');
    expectOk(await move({ type: 'IN', quantity: 2, expiresOn: isoDay(40), lotNumber: 'LATE' }), 'lot late');
    expectOk(await move({ type: 'IN', quantity: 1.5, expiresOn: isoDay(5), lotNumber: 'SOON' }), 'lot soon');
    const lots = expectOk(await ctx.sa.get(`/reagents/${ctx.cotton.id}/lots`), 'lots').data;
    expect(lots.length === 2 && lots[0].lotNumber === 'SOON' && lots[0].level === 1 && lots[1].level === 0, 'earliest first, graded', lots);
    const r = expectOk(await ctx.sa.get(`/reagents/${ctx.cotton.id}`), 'reagent').data;
    expect(r.nextExpiry === isoDay(5), 'nextExpiry', r);
    ctx.soon = lots[0];
    ctx.late = lots[1];
  }],

  ['FEFO: an outgoing movement takes the earliest batch first', async () => {
    // the norm-free tube path: cotton has norms now, so use the two-person rule-free OUT only if allowed
    const out = await ctx.sa.post(`/reagents/${ctx.cotton.id}/movements`, { type: 'OUT', quantity: 2 });
    if (out.status === 409 && out.error?.code === 'USE_WRITEOFF') {
      // two-person control is on: a write-off takes the same path
      const w = expectStatus(await ctx.sa.post('/lab-control/writeoffs', { reagentId: ctx.cotton.id, quantity: 2, reason: 'DAMAGED' }), 201, 'writeoff').data;
      const approver = ctx.reg; // may not have the right; fall back to super admin
      const ok = await approver.post(`/lab-control/writeoffs/${w.id}/approve`, {});
      if (ok.status !== 200 && ok.status !== 201) expectOk(await ctx.sa.post(`/lab-control/writeoffs/${w.id}/approve`, {}), 'approve');
    } else expectOk(out, 'out');
    const lots = expectOk(await ctx.sa.get(`/reagents/${ctx.cotton.id}/lots`), 'lots').data;
    const soon = lots.find((l) => l.id === ctx.soon.id);
    const late = lots.find((l) => l.id === ctx.late.id);
    expect(soon.remainingQty === 0 && late.remainingQty === 1.5, 'SOON emptied first, 0.5 from LATE', lots);
  }],

  ['expired batch write-off takes that batch; expiring list', async () => {
    // age the LATE batch past its date
    await sql(`UPDATE reagent_lots SET expires_on = $2::date WHERE id = $1`, [ctx.late.id, isoDay(-2)]);
    expectStatus(await ctx.sa.post('/lab-control/writeoffs', { reagentId: ctx.cotton.id, quantity: 9, reason: 'EXPIRED', lotId: ctx.late.id }), 409, 'more than the batch');
    expectStatus(await ctx.sa.post('/lab-control/writeoffs', { reagentId: ctx.kit.id, quantity: 1, reason: 'EXPIRED', lotId: ctx.late.id }), 400, 'batch of another reagent');
    const w = expectStatus(await ctx.sa.post('/lab-control/writeoffs', { reagentId: ctx.cotton.id, quantity: 1.5, reason: 'EXPIRED', lotId: ctx.late.id }), 201, 'expired writeoff').data;
    expect(w.lot?.id === ctx.late.id, 'writeoff shows the batch', w);
    const list = expectOk(await ctx.sa.get('/reagents/expiring?days=30'), 'expiring').data;
    expect(list.some((l) => l.id === ctx.late.id && l.level === 2), 'expired batch listed', list.length);
    ctx.writeoff = w;
    const ok = await ctx.sa.post(`/lab-control/writeoffs/${w.id}/approve`, {});
    if (ok.status === 200 || ok.status === 201) {
      ctx.writeoff = null;
      const lots = expectOk(await ctx.sa.get(`/reagents/${ctx.cotton.id}/lots`), 'lots').data;
      expect(lots.find((l) => l.id === ctx.late.id).remainingQty === 0, 'approved write-off emptied that batch', lots);
    }
  }],

  ['clean-up: restore norms, cancel the write-off, deactivate reagents', async () => {
    if (ctx.writeoff) await ctx.sa.post(`/lab-control/writeoffs/${ctx.writeoff.id}/reject`, { note: 'smoke' });
    expectOk(await ctx.sa.put(`/lab-control/norms/by-service/${ctx.s1.id}`, { items: ctx.keep1 }), 'restore s1');
    expectOk(await ctx.sa.put(`/lab-control/norms/by-service/${ctx.s2.id}`, { items: ctx.keep2 }), 'restore s2');
    await sql(`UPDATE reagent_control_runs SET cancelled_at = now(), cancel_reason = 'smoke' WHERE day = $1 AND service_id = $2 AND cancelled_at IS NULL`, [ctx.day, ctx.s1.id]);
    for (const r of [ctx.kit, ctx.cotton, ctx.agar]) expectOk(await ctx.sa.patch(`/reagents/${r.id}`, { isActive: false }), 'deactivate');
  }],
];

await runScenarios('Warehouse gaps smoke', scenarios, ctx);
