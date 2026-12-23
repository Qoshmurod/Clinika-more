// Hygiene training: program, group with test results, approval by a second person, certificates, revocation.
//   node test/smoke/hygiene-training.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { expect, expectOk, expectStatus, manager, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = {};
const BASE = '/hygiene-training';
const url = () => `${BASE}/groups/${ctx.group.id}`;
const isPdf = (r) => r.status === 200 && r.buffer.subarray(0, 5).toString() === '%PDF-';
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
/** Names, the pass mark and the validity are made-up test data. */
const body = (participants, over = {}) => ({ organization: `Test tashkilot ${ctx.tag}`, trainerName: 'Test O‘qituvchi', startsOn: day(-3), endsOn: day(-2), participants, ...over });
const fails = (r, status, code) => expect(r.status === status && r.error.code === code, code, r.body);

const scenarios = [
  ['programs: unique names, limits, permissions', async () => {
    ctx.sa = await superAdmin();
    ctx.mgr = await manager();
    ctx.reg = await registrar();
    ctx.tag = uid();
    ctx.program = expectStatus(await ctx.sa.post(`${BASE}/programs`, { name: `Dastur ${ctx.tag}`, hours: 6, passPercent: 70, validityMonths: 5 }), 201, 'program').data;
    fails(await ctx.sa.post(`${BASE}/programs`, { name: `DASTUR ${ctx.tag}` }), 409, 'NAME_TAKEN');
    expectStatus(await ctx.sa.post(`${BASE}/programs`, { name: `X ${ctx.tag}`, passPercent: 101 }), 400, 'pass mark');
    expectStatus(await ctx.reg.get(`${BASE}/programs`), 403, 'registrar');
    ctx.free = expectStatus(await ctx.sa.post(`${BASE}/programs`, { name: `Belgisiz ${ctx.tag}` }), 201, 'no pass mark').data;
    expect(ctx.free.passPercent === null && ctx.free.validityMonths === null, 'nothing assumed', ctx.free);
  }],

  ['group: participants and scores', async () => {
    const create = (b) => ctx.mgr.post(`${BASE}/groups`, { programId: ctx.program.id, ...b });
    expectStatus(await create(body([], { endsOn: day(-9) })), 400, 'dates');
    fails(await create(body([{ fullName: 'Birinchi Odam', correct: 5 }])), 400, 'TRAINING_SCORE');
    fails(await create(body([{ fullName: 'Birinchi Odam', correct: 21, total: 20 }])), 400, 'TRAINING_SCORE');
    ctx.group = expectStatus(await create(body([])), 201, 'group').data;
    expect(/^\d{4}\/\d{4}$/.test(ctx.group.groupNumber) && ctx.group.passPercent === 70, 'number and pass mark', ctx.group);
    fails(await ctx.mgr.post(`${url()}/submit`), 400, 'TRAINING_INCOMPLETE');
    const people = [
      { fullName: `Aliyev Birinchi ${ctx.tag}`, birthDate: '1990-01-31', job: 'Oshpaz', correct: 14, total: 20 },
      { fullName: `Valiyev Ikkinchi ${ctx.tag}`, correct: 13, total: 20, passed: true },
      { fullName: `Soliyev Uchinchi ${ctx.tag}`, attended: false },
      { fullName: `Karimov To‘rtinchi ${ctx.tag}` },
    ];
    const saved = expectOk(await ctx.mgr.put(url(), body(people)), 'save').data;
    expect(saved.participants.map((p) => p.passed).join() === 'true,false,false,', 'the score decides', saved.participants);
    fails(await ctx.mgr.post(`${url()}/submit`), 400, 'TRAINING_INCOMPLETE');
    people[3] = { ...people[3], correct: 20, total: 20 };
    expectOk(await ctx.mgr.put(url(), body(people, { endsOn: day(3) })), 'still running');
    fails(await ctx.mgr.post(`${url()}/submit`), 400, 'TRAINING_NOT_FINISHED');
    expectOk(await ctx.mgr.put(url(), body(people)), 'complete');
    expectOk(await ctx.mgr.post(`${url()}/submit`), 'submit');
    fails(await ctx.mgr.put(url(), body(people)), 409, 'REPORT_STATUS');
  }],

  ['approval: another person, own form needed, certificates numbered', async () => {
    fails(await ctx.mgr.post(`${url()}/approve`), 403, 'SAME_PERSON');
    fails(await ctx.sa.post(`${url()}/approve`), 409, 'CERTIFICATE_FORM_MISSING');
    const { id: _id, ...program } = ctx.program;
    expectOk(await ctx.sa.put(`${BASE}/programs/${ctx.program.id}`, { ...program, certificateTitle: 'Test guvohnoma', certificateText: 'Test matn' }), 'form');
    const g = expectOk(await ctx.sa.post(`${url()}/approve`), 'approve').data;
    const [a, b, c, d] = g.participants;
    const [seqA, seqD] = [a, d].map((p) => Number(p.certificateNumber.slice(0, 4)));
    expect(seqD === seqA + 1 && b.certificateNumber === null && c.certificateNumber === null, 'only those who passed, in order', g.participants);
    expect(a.validUntil > a.issuedOn && g.certificateTitle === 'Test guvohnoma', 'validity and form', a);
    ctx.group = g;
    expect(isPdf(await ctx.mgr.raw(`${url()}/certificates`)), 'group pdf');
    expect(isPdf(await ctx.mgr.raw(`${url()}/certificates/${a.id}`)), 'one pdf');
    expectStatus(await ctx.mgr.raw(`${url()}/certificates/${b.id}`), 404, 'failed person');
    expectStatus(await ctx.reg.raw(`${url()}/certificates`), 403, 'registrar pdf');
    fails(await ctx.mgr.delete(url()), 409, 'REPORT_STATUS');
  }],

  ['certificate register: search, expiry, revocation', async () => {
    const list = async (query) => expectOk(await ctx.mgr.get(`${BASE}/certificates?search=${ctx.tag}${query}`), 'list').data;
    const [a, , , d] = ctx.group.participants;
    expect((await list('')).length === 2, 'both');
    await sql(`UPDATE hygiene_participants SET valid_until = current_date + 10 WHERE id = $1`, [a.id]);
    expect((await list('&state=EXPIRING')).map((x) => x.id).join() === a.id, 'expiring');
    await sql(`UPDATE hygiene_participants SET valid_until = current_date - 2 WHERE id = $1`, [a.id]);
    expect((await list('&state=EXPIRED')).map((x) => x.id).join() === a.id, 'expired');
    expectStatus(await ctx.mgr.post(`${BASE}/certificates/${d.id}/revoke`, {}), 400, 'reason');
    expectOk(await ctx.sa.post(`${BASE}/certificates/${d.id}/revoke`, { reason: 'Xato ism' }), 'revoke');
    fails(await ctx.sa.post(`${BASE}/certificates/${d.id}/revoke`, { reason: 'Xato ism' }), 409, 'REPORT_STATUS');
    const [revoked] = await list('&state=REVOKED');
    expect(revoked.id === d.id && revoked.revokeReason === 'Xato ism', 'revoked', revoked);
    expectStatus(await ctx.mgr.raw(`${url()}/certificates/${d.id}`), 404, 'no print of a revoked one');
  }],

  ['no pass mark: the trainer decides; drafts can be deleted', async () => {
    const g = expectStatus(await ctx.mgr.post(`${BASE}/groups`, { programId: ctx.free.id, ...body([{ fullName: 'Qo‘lda Baholangan', passed: false }]) }), 201, 'group').data;
    expect(g.participants[0].passed === false, 'chosen', g.participants);
    expectOk(await ctx.mgr.post(`${BASE}/groups/${g.id}/submit`), 'submit');
    expectOk(await ctx.sa.post(`${BASE}/groups/${g.id}/return`, { reason: 'Tekshiring' }), 'return');
    expectOk(await ctx.mgr.delete(`${BASE}/groups/${g.id}`), 'delete');
  }],

  ['clean-up', async () => {
    await sql(`DELETE FROM hygiene_groups WHERE id = $1`, [ctx.group.id]);
    await sql(`DELETE FROM hygiene_programs WHERE id = ANY($1::uuid[])`, [[ctx.program.id, ctx.free.id]]);
  }],
];

await runScenarios('hygiene training', scenarios, ctx);
