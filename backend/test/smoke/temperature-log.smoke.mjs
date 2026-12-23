// Temperature log: rules of a device, readings, out of range with an action, late and missed ones, monthly printout.
//   node test/smoke/temperature-log.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { expect, expectOk, expectStatus, manager, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const rules = (over = {}) => ({ equipmentId: ctx.equipmentId, name: 'Yuqori kamera', low: 2, high: 8, shifts: [{ name: 'Kechqurun', until: '23:59' }, { name: 'Ertalab', until: '00:01' }], weekdays: [1, 2, 3, 4, 5, 6, 7], ...over });
const board = async (day) => expectOk(await ctx.sa.get(`/temperature-log${day ? `?day=${day}` : ''}`), 'day').data;
const mine = async (day) => (await board(day)).points.find((p) => p.id === ctx.point.id);

const scenarios = [
  ['rules of a point', async () => {
    ctx.sa = await superAdmin();
    ctx.mgr = await manager();
    ctx.reg = await registrar();
    ctx.equipmentId = expectStatus(await ctx.sa.post('/equipment', { name: `Sovutgich ${uid()}` }), 201, 'equipment').data.id;
    expectStatus(await ctx.sa.post('/temperature-log/points', rules({ low: null, high: null })), 400, 'no limits');
    expectStatus(await ctx.sa.post('/temperature-log/points', rules({ low: 9 })), 400, 'low above high');
    expectStatus(await ctx.reg.get('/temperature-log'), 403, 'registrar');
    ctx.point = expectStatus(await ctx.sa.post('/temperature-log/points', rules()), 201, 'point').data;
    expect(ctx.point.schedule.shifts.map((s) => s.name).join() === 'Ertalab,Kechqurun', 'shifts by time', ctx.point);
    ctx.today = (await board()).today;
    const p = await mine();
    expect(p.slots.length === 1 && p.slots[0].state === 'WAITING', 'a time before the start is not missed', p.slots);
    // move the start back so that there are past days
    await sql(`UPDATE temperature_schedules SET valid_from = valid_from - 3, created_at = created_at - interval '3 days' WHERE point_id = $1`, [ctx.point.id]);
    expect((await mine(addDays(ctx.today, -1))).slots.every((s) => s.state === 'MISSED'), 'yesterday is missed');
    expect(!(await mine(addDays(ctx.today, -4)))?.slots.length, 'nothing before the start');
  }],

  ['readings', async () => {
    const url = `/temperature-log/points/${ctx.point.id}/readings`;
    const post = (body) => ctx.sa.post(url, { day: ctx.today, shift: 1, ...body });
    expectStatus(await post({}), 400, 'neither value nor reason');
    expectStatus(await post({ value: 4.25 }), 400, 'one decimal');
    expectStatus(await post({ day: addDays(ctx.today, 1), value: 4 }), 400, 'future');
    expectStatus(await post({ shift: 2, value: 4 }), 400, 'no such time');
    const out = expectStatus(await post({ value: 9.5 }), 201, 'out').data;
    expect(out.state === 'OUT' && !out.reading.isLate && out.reading.high === 8 && out.reading.createdBy, 'out of range', out);
    expectStatus(await post({ value: 5 }), 409, 'twice');
    const acted = expectOk(await ctx.sa.put(`/temperature-log/readings/${out.reading.id}/action`, { action: 'Eshik yopildi, 1 soatda 5 °C' }), 'action').data;
    expect(acted.reading.action, 'action kept', acted);
    const yesterday = addDays(ctx.today, -1);
    const late = expectStatus(await post({ day: yesterday, value: 4 }), 201, 'late').data;
    expect(late.state === 'OK' && late.reading.isLate, 'late', late);
    const skipped = expectStatus(await post({ day: yesterday, shift: 0, note: 'Uskuna ta’mirda' }), 201, 'not measured').data;
    expect(skipped.state === 'NOT_MEASURED', 'not measured', skipped);
    expectStatus(await ctx.sa.put(`/temperature-log/readings/${late.reading.id}`, { value: 1.5 }), 400, 'reason is required');
    const fixed = expectOk(await ctx.sa.put(`/temperature-log/readings/${late.reading.id}`, { value: 1.5, reason: 'Noto‘g‘ri yozilgan' }), 'correct').data;
    expect(fixed.state === 'OUT' && fixed.reading.correctReason, 'corrected', fixed);
  }],

  ['new rules leave earlier days alone', async () => {
    const changed = expectOk(await ctx.sa.put(`/temperature-log/points/${ctx.point.id}`, rules({ high: 12 })), 'change').data;
    expect(changed.schedule.validFrom === addDays(ctx.today, 1) && changed.schedule.high === 12, 'from tomorrow', changed);
    const today = await mine();
    expect(today.schedule.high === 8 && today.slots.find((s) => s.shift === 1).state === 'OUT', 'still out', today);
    const month = ctx.today.slice(0, 7);
    const m = expectOk(await ctx.sa.get(`/temperature-log/points/${ctx.point.id}/month?month=${month}`), 'month').data;
    const sum = m.totals.measured + m.totals.notMeasured + m.totals.missed;
    expect(sum === m.totals.expected && m.totals.out >= 1 && m.totals.max === 9.5, 'totals', m.totals);
    const problems = expectOk(await ctx.sa.get(`/temperature-log/problems?month=${month}`), 'problems').data.filter((x) => x.point.id === ctx.point.id);
    expect(problems.length === m.totals.out + m.totals.missed + m.totals.notMeasured, 'problems', problems);
    for (const path of [`/temperature-log/export?month=${month}`, `/temperature-log/points/${ctx.point.id}/export?month=${month}`]) {
      const x = await ctx.sa.raw(path);
      expect(x.status === 200 && x.buffer.subarray(0, 2).toString() === 'PK', path);
    }
  }],

  ['a pause is not missed readings', async () => {
    const save = async (over) => expectOk(await ctx.sa.put(`/temperature-log/points/${ctx.point.id}`, rules({ high: 12, ...over })), 'save').data;
    expect(!(await save({ isActive: false })).isActive, 'closed');
    await sql('UPDATE temperature_points SET closed_on = closed_on - 2 WHERE id = $1', [ctx.point.id]);
    expect((await save({ isActive: true })).isActive, 'open again');
    expect((await mine(addDays(ctx.today, -2)))?.slots.length === 0, 'the pause expects nothing');
    expect((await mine(addDays(ctx.today, -3))).slots.length === 1, 'before the pause it does');
    expect((await mine(addDays(ctx.today, 1))).slots.length === 2, 'and after it');
  }],
];

await runScenarios('temperature-log', scenarios, ctx);
