// Medical record: drafts, signing, addenda, who may read what, the journal.
//   node test/smoke/medical-records.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { asUser, createPatient, expect, expectOk, expectStatus, pickServices, registrar, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const ctx = { cleanup: [] };
const PASSWORD = 'Smoke-Pass-2026!';
const note = (ticket) => `/medical-records/tickets/${ticket.id}/note`;
const record = (api, patient = ctx.patient) => api.get(`/medical-records/patients/${patient.id}`);
const entryOf = (rows, ticket) => rows.find((r) => r.ticketId === ticket.id);
const journal = (entityId, action) => sql('SELECT user_id, new_value FROM audit_logs WHERE entity_id = $1 AND action::text = $2 ORDER BY created_at', [entityId, action]);

const doctorApi = async (doctor) => asUser(expectStatus(await ctx.sa.get(`/users/${doctor.userId}`), 200, 'doctor user').data.login);
const freeDoctor = async (doctorId) => {
  for (const t of expectStatus(await ctx.sa.get(`/queues?doctorId=${doctorId}&status=IN_PROGRESS&limit=10`), 200, 'busy').data) {
    expectStatus(await ctx.sa.post(`/queues/${t.id}/complete`, {}), 200, 'complete leftover');
  }
};
const startVisit = async (pick, api) => {
  const res = expectStatus(await ctx.reg.post('/registrations', {
    idempotencyKey: crypto.randomUUID(), patientId: ctx.patient.id, items: [{ serviceId: pick.service.id, doctorId: pick.doctor.id }], method: 'CASH', paidAmount: pick.service.price,
  }), 201, 'checkout').data;
  const [ticket] = res.tickets;
  await freeDoctor(pick.doctor.id);
  expectStatus(await api.get(note(ticket)), 404, 'no note before the visit');
  expectOk(await ctx.sa.post(`/queues/${ticket.id}/call`), 'call');
  expectOk(await api.post(`/queues/${ticket.id}/start`), 'start');
  return ticket;
};
/** A staff account with exactly these codes, and optionally departments. */
/** `extra`: more fields of the account, e.g. `{ branchId: null }` for the head office. */
const staffWith = async (permissions, departmentIds, extra = {}) => {
  const role = expectStatus(await ctx.sa.post('/roles', { name: `Smoke ${uid()}`, permissions, ...(departmentIds ? { departmentIds } : {}) }), 201, 'role').data;
  const login = `rec${uid()}`;
  const user = expectStatus(await ctx.sa.post('/users', { login, password: PASSWORD, role: 'STAFF', roleId: role.id, firstName: 'Rec', lastName: 'Smoke', ...extra }), 201, 'staff').data;
  ctx.cleanup.push(async () => {
    await ctx.sa.delete(`/users/${user.id}`);
    await ctx.sa.delete(`/roles/${role.id}`);
  });
  return asUser(login, PASSWORD);
};
const refused = async (text, params) => {
  try {
    await sql(text, params);
    return false;
  } catch (error) {
    if (/signed medical record/.test(error.message)) return true;
    throw error;
  }
};

const scenarios = [
  ['draft: only the doctor of the visit writes, versions protect from overwriting', async () => {
    ctx.sa = await superAdmin();
    ctx.reg = await registrar();
    [ctx.a, ctx.b] = await pickServices(ctx.sa, 2);
    ctx.docA = await doctorApi(ctx.a.doctor);
    ctx.docB = await doctorApi(ctx.b.doctor);
    ctx.patient = await createPatient(ctx.reg);
    ctx.ticket = await startVisit(ctx.a, ctx.docA);
    expect(expectOk(await ctx.docA.get(note(ctx.ticket)), 'empty').data === null, 'nothing yet');
    expectStatus(await ctx.docA.put(note(ctx.ticket), { version: 0 }), 400, 'empty note');
    expectStatus(await ctx.docA.put(note(ctx.ticket), { version: 0, diagnosis: 'x', diagnosisCode: 'gripp' }), 400, 'bad code');
    for (const [who, api] of [['other doctor', ctx.docB], ['super admin', ctx.sa], ['registrar', ctx.reg]]) {
      expectStatus(await api.put(note(ctx.ticket), { version: 0, diagnosis: 'x' }), 403, `${who} writes`);
      expectStatus(await api.get(note(ctx.ticket)), 403, `${who} opens the editor`);
    }
    const saved = expectOk(await ctx.docA.put(note(ctx.ticket), { version: 0, complaint: 'Bosh og‘rig‘i', diagnosisCode: 'i10' }), 'draft').data;
    expect(saved.status === 'DRAFT' && saved.version === 1 && saved.diagnosisCode === 'I10', 'draft', saved);
    expect(expectStatus(await ctx.docA.put(note(ctx.ticket), { version: 0, complaint: 'z' }), 409, 'old window').error.code === 'NOTE_CHANGED', 'code');
    const two = await Promise.all([1, 2].map((n) => ctx.docA.put(note(ctx.ticket), { version: 1, complaint: `v${n}` })));
    expect(two.map((r) => r.status).sort().join() === '200,409', 'two windows at once', two.map((r) => r.status));
    expect(expectOk(await ctx.docA.get('/medical-records/drafts'), 'drafts').data.some((d) => d.ticketId === ctx.ticket.id), 'listed as unsigned');
    ctx.noteId = saved.id;
  }],

  ['a draft is not shown to others, not even to the super admin', async () => {
    const e = entryOf(expectOk(await record(ctx.sa), 'record').data, ctx.ticket);
    expect(e.readable && e.draft && e.note === null, 'draft hidden', e);
    expect(entryOf(expectOk(await record(ctx.docA), 'own').data, ctx.ticket).note?.complaint, 'author sees it');
  }],

  ['signing: the note is final in the API and in the database', async () => {
    const body = { version: 2, complaint: 'Bosh og‘rig‘i', findings: 'AQB 150/95', diagnosis: 'Gipertoniya', diagnosisCode: 'I10', recommendations: 'Dam olish' };
    const signed = expectOk(await ctx.docA.post(`${note(ctx.ticket)}/sign`, body), 'sign').data;
    expect(signed.status === 'SIGNED' && signed.signedAt && signed.signedBy, 'signed', signed);
    expect(expectStatus(await ctx.docA.put(note(ctx.ticket), { ...body, version: 3 }), 409, 'edit').error.code === 'NOTE_SIGNED', 'code');
    expect(await refused('UPDATE medical_notes SET diagnosis = $2 WHERE id = $1', [ctx.noteId, 'x']), 'database refuses UPDATE');
    expect(await refused('DELETE FROM medical_notes WHERE id = $1', [ctx.noteId]), 'database refuses DELETE');
    expect(!expectOk(await ctx.docA.get('/medical-records/drafts'), 'drafts').data.some((d) => d.ticketId === ctx.ticket.id), 'no longer a draft');
    expectOk(await ctx.docA.post(`/queues/${ctx.ticket.id}/complete`), 'complete');
  }],

  ['addendum: by the doctor of the visit only, kept as written', async () => {
    const url = `/medical-records/notes/${ctx.noteId}/addenda`;
    expectStatus(await ctx.docB.post(url, { text: 'begona' }), 403, 'other doctor');
    expectStatus(await ctx.sa.post(url, { text: 'admin' }), 403, 'super admin');
    const view = expectOk(await ctx.docA.post(url, { text: 'Allergiya: penitsillin' }), 'addendum').data;
    expect(view.addenda.length === 1 && view.addenda[0].author && view.diagnosis === 'Gipertoniya', 'addendum', view);
    expect(await refused('UPDATE medical_note_addenda SET text = $2 WHERE note_id = $1', [ctx.noteId, 'x']), 'database refuses');
  }],

  ['reading: registrar never, own department yes, other departments without text', async () => {
    expectStatus(await record(ctx.reg), 403, 'registrar');
    const history = expectOk(await ctx.reg.get(`/patients/${ctx.patient.id}/history`), 'history').data.visits;
    expect(history.length === 1 && !('diagnosis' in history[0]) && !('complaint' in history[0]) && !('notes' in history[0]), 'history without texts', history);
    expectStatus(await record(ctx.docB), 403, 'doctor without this patient');
    ctx.ticketB = await startVisit(ctx.b, ctx.docB);
    const seen = entryOf(expectOk(await record(ctx.docB), 'now in the queue').data, ctx.ticket);
    expect(seen && !seen.readable && seen.note === null && seen.legacy === null && !JSON.stringify(seen).includes('Gipertoniya'), 'other department', seen);
    const none = await staffWith(['PATIENTS_VIEW', 'MEDICAL_RECORDS_VIEW']);
    expect(!entryOf(expectOk(await record(none), 'no departments').data, ctx.ticket).readable, 'view code without a department');
    const all = await staffWith(['PATIENTS_VIEW', 'MEDICAL_RECORDS_VIEW_ALL']);
    expect(entryOf(expectOk(await record(all), 'all').data, ctx.ticket).note.diagnosis === 'Gipertoniya', 'view all');
    expectStatus(await all.put(note(ctx.ticketB), { version: 0, diagnosis: 'x' }), 403, 'reader cannot write');
  }],

  ['texts of earlier completions are shown to those with access and never erased', async () => {
    expectOk(await ctx.docB.post(`/queues/${ctx.ticketB.id}/complete`, { diagnosis: 'Eski matn' }), 'complete with text');
    expect(entryOf(expectOk(await record(ctx.docB), 'record').data, ctx.ticketB).legacy.diagnosis === 'Eski matn', 'legacy text');
    expect(entryOf(expectOk(await record(ctx.docA), 'record').data, ctx.ticketB).legacy === null, 'not for another department');
  }],

  ['templates: managed by permission, offered to the doctors of the department', async () => {
    const body = { name: `Smoke ${uid()}`, departmentId: ctx.a.department, complaint: 'Shikoyat matni', diagnosisCode: 'i10' };
    expectStatus(await ctx.docA.post('/medical-records/templates', body), 403, 'doctor without the code');
    expectStatus(await (await staffWith(['MEDICAL_TEMPLATES_MANAGE'])).post('/medical-records/templates', body), 403, 'shared by all branches: not from a branch');
    const manager = await staffWith(['MEDICAL_TEMPLATES_MANAGE'], undefined, { branchId: null });
    expectStatus(await record(manager), 403, 'template manager reads no records');
    expectStatus(await manager.post('/medical-records/templates', { name: 'Bo‘sh' }), 400, 'empty');
    const own = expectStatus(await manager.post('/medical-records/templates', body), 201, 'department template').data;
    const shared = expectStatus(await manager.post('/medical-records/templates', { ...body, departmentId: null }), 201, 'shared template').data;
    const offered = async (api) => expectOk(await api.get('/medical-records/templates?forNote=true'), 'offered').data.map((t) => t.id);
    const [a, b] = [await offered(ctx.docA), await offered(ctx.docB)];
    expect(a.includes(own.id) && a.includes(shared.id) && !b.includes(own.id) && b.includes(shared.id), 'by department', { a, b });
    expect(expectOk(await manager.put(`/medical-records/templates/${own.id}`, { ...body, complaint: 'Yangi' }), 'update').data.complaint === 'Yangi', 'updated');
    for (const t of [own, shared]) expectOk(await manager.delete(`/medical-records/templates/${t.id}`), 'delete');
    expectStatus(await manager.delete(`/medical-records/templates/${own.id}`), 404, 'gone');
  }],

  ['printable summary: signed notes, for those who may read them', async () => {
    const rows = expectOk(await record(ctx.docA), 'record').data;
    const url = (ticket) => `/medical-records/visits/${entryOf(rows, ticket).visitId}/summary`;
    const pdf = await ctx.docA.raw(url(ctx.ticket));
    expect(pdf.status === 200 && pdf.buffer.subarray(0, 5).toString() === '%PDF-', 'pdf', pdf.status);
    expectStatus(await ctx.docB.get(url(ctx.ticket)), 403, 'other department');
    expectStatus(await ctx.reg.get(url(ctx.ticket)), 403, 'registrar');
    expectStatus(await ctx.docB.get(url(ctx.ticketB)), 409, 'nothing signed');
    expect((await journal(ctx.noteId, 'EXPORT')).length === 1, 'print is in the journal');
    if (process.env.PDF_OUT) (await import('node:fs')).writeFileSync(process.env.PDF_OUT, pdf.buffer);
  }],

  ['journal: every opening and edit, without the text', async () => {
    const views = await journal(ctx.patient.id, 'VIEW');
    expect(views.length >= 6, 'openings', views.length);
    const [sign] = await journal(ctx.noteId, 'SIGN');
    expect(sign?.new_value.changedFields.includes('diagnosis'), 'sign entry', sign);
    const edits = [...(await journal(ctx.noteId, 'CREATE')), ...(await journal(ctx.noteId, 'UPDATE')), sign];
    expect(edits.length >= 4 && !/Gipertoniya|penitsillin|150\/95/.test(JSON.stringify([...edits, ...views])), 'no medical text in the journal', edits);
  }],
];

await runScenarios('medical records', scenarios, ctx);
for (const undo of ctx.cleanup) await undo();
