// Batch 2 / stream B (files): organization contracts + client lists, checkout contract selection,
// guarantee letters, patient import / delete — needs the demo seed:
//   node test/smoke/files-stream.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { request as httpRequest } from 'node:http';
import { MIME, csvFile, docxFile, docxTablesFile, exeFile, formData, oleFile, pdfFile, xlsxFile, xlsxSharedStringFile } from './fixtures.mjs';
import { API, asUser, createPatient, expect, expectOk, expectStatus, manager, pickServices, registrar, runScenarios, superAdmin, uid } from './lib.mjs';

const ctx = { tag: uid() };
const PASSWORD = 'Smoke2026x';
const file = (name, type, data) => ({ name, type, data });
const checkoutBody = (patientId, contractId) => ({
  idempotencyKey: crypto.randomUUID(),
  ...(patientId ? { patientId } : {}),
  items: [{ serviceId: ctx.pick.service.id, doctorId: ctx.pick.doctor.id }],
  method: 'CONTRACT',
  ...(contractId ? { contractId } : {}),
  paidAmount: 0,
});
/**
 * A multipart upload whose body is sent in two steps: the headers and the start of the file now, the rest when
 * `finish()` is called (a slow client). Resolves `done` with `{ status, body }`.
 */
const slowUpload = (token, path, name, content) => {
  const boundary = `smoke${uid()}`;
  const url = new URL(`${API}${path}`);
  const req = httpRequest({
    method: 'POST', hostname: url.hostname, port: url.port, path: url.pathname + url.search,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Transfer-Encoding': 'chunked' },
  });
  const done = new Promise((resolve, reject) => {
    req.on('response', (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
    });
    req.on('error', reject);
  });
  req.write(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: text/csv\r\n\r\n`);
  req.write(content.subarray(0, 10));
  return { done, finish: () => req.end(Buffer.concat([content.subarray(10), Buffer.from(`\r\n--${boundary}--\r\n`)])) };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Local 9-digit form of a +998 phone (as people write it in lists). */
const localPhone = (phone) => phone.replace(/\D/g, '').slice(-9).replace(/^(\d{2})(\d{3})(\d{2})(\d{2})$/, '$1 $2 $3 $4');

const clientsXlsx = () => {
  const t = ctx.tag;
  return xlsxFile(
    [
      [`«Smoke ${t}» MChJ xodimlari ro‘yxati`, '', '', '', ''],
      [],
      ['№', 'F.I.O', 'Telefon', 'Tug‘ilgan yili', 'Lavozim'],
      [1, `${ctx.pA.lastName} O'tkir`, localPhone(ctx.pA.phone), 1990, 'Direktor'],
      [2, `Yangiyev${t} Akmal Karimovich`, '', 1985, 'Hisobchi'],
      [3, `Ikkinchiyeva${t} Dilnoza Rustam qizi`, '+998 91 555 44 33', '', 'Kotiba'],
      [],
      [4, `Yangiyev${t} Akmal Karimovich`, '', '', ''],
      [5, 'Aliyev', '', '', ''],
    ],
    { merges: [{ s: { r: 0, c: 0 }, e: { r: 0, c: 4 } }] },
  );
};

await runScenarios(
  'Files stream — organization contracts, guarantee letters, patient import',
  [
    ['login + fixtures: manager (CONTRACTS_MANAGE), registrar, a CONTRACTS_VIEW-only staff', async () => {
      ctx.sa = await superAdmin();
      ctx.mgr = await manager();
      ctx.reg = await registrar();
      const role = expectStatus(await ctx.sa.post('/roles', {
        name: `Viewer ${ctx.tag}`, description: 'files smoke', permissions: ['CONTRACTS_VIEW', 'GUARANTEE_LETTERS_VIEW'],
      }), 201, 'viewer role').data;
      ctx.viewerRoleId = role.id;
      ctx.viewerLogin = `viewer${ctx.tag}`;
      ctx.viewerId = expectStatus(await ctx.sa.post('/users', {
        login: ctx.viewerLogin, password: PASSWORD, role: 'STAFF', roleId: role.id, firstName: 'Viewer', lastName: 'Smoke',
      }), 201, 'viewer user').data.id;
      ctx.viewer = await asUser(ctx.viewerLogin, PASSWORD);
      ctx.pA = await createPatient(ctx.mgr);
      ctx.pB = await createPatient(ctx.mgr);
      ctx.pdf = pdfFile(`Shartnoma ${ctx.tag}`);
      ctx.contractFileName = `Shartnoma №${ctx.tag} (o‘zbek).pdf`;
    }],
    ['create contract with xlsx client list → created/linked counts', async () => {
      const res = expectStatus(await ctx.mgr.upload('/organization-contracts', formData(
        { contractNumber: `SM-${ctx.tag}`, organization: `«Smoke ${ctx.tag}» MChJ`, note: 'smoke', startDate: '2026-01-01' },
        { contract: file(ctx.contractFileName, MIME.pdf, ctx.pdf), clients: file('xodimlar.xlsx', MIME.xlsx, clientsXlsx()) },
      )), 201, 'create');
      ctx.contract = res.data.contract;
      const imp = res.data.import;
      expect(imp.total === 5 && imp.created === 2 && imp.linked === 1 && imp.alreadyInList === 1 && imp.skipped === 1, 'import counts', imp);
      expect(imp.errors.length === 1 && imp.errors[0].row === 9, 'error row = spreadsheet row', imp.errors);
      expect(imp.columns.full === 'F.I.O' && imp.columns.phone === 'Telefon' && imp.columns.birth === 'Tug‘ilgan yili' && imp.columns.position === 'Lavozim', 'columns', imp.columns);
      expect(ctx.contract.hasFile && ctx.contract.fileName === ctx.contractFileName && ctx.contract.clientsFileName === 'xodimlar.xlsx', 'file info', ctx.contract);
      expect(ctx.contract.clientsCount === 3 && ctx.contract.isActive === true && ctx.contract.startDate === '2026-01-01', 'contract view', ctx.contract);
      expect(!('fileData' in ctx.contract), 'file bytes never in JSON', Object.keys(ctx.contract));
      const clients = expectStatus(await ctx.mgr.get(`/organization-contracts/${ctx.contract.id}/clients?limit=50`), 200, 'clients').data;
      const a = clients.find((c) => c.patientId === ctx.pA.id);
      expect(clients.length === 3 && a?.position === 'Direktor' && a.patientCode === ctx.pA.patientCode, 'existing patient linked with position', clients);
      const created = clients.find((c) => c.lastName === `Yangiyev${ctx.tag}`);
      expect(created && created.firstName === 'Akmal' && created.middleName === 'Karimovich' && created.birthDate === null, 'new patient, year only → no date (D11)', created);
      ctx.yangiyevId = created.patientId;
      ctx.ikkinchiyevaId = clients.find((c) => c.lastName === `Ikkinchiyeva${ctx.tag}`)?.patientId;
      expect(clients.find((c) => c.patientId === ctx.ikkinchiyevaId)?.middleName === 'Rustam qizi', 'patronymic "Rustam qizi"', clients);
    }],
    ['list / detail / options', async () => {
      const list = expectStatus(await ctx.viewer.get(`/organization-contracts?search=SM-${ctx.tag}`), 200, 'list');
      const row = list.data[0];
      expect(list.meta.total === 1 && row.clientsCount === 3 && row.paymentsCount === 0 && row.hasFile === true, 'list row', row);
      expectStatus(await ctx.viewer.get(`/organization-contracts/${ctx.contract.id}`), 200, 'detail');
      const options = expectStatus(await ctx.reg.get(`/organization-contracts/options?patientId=${ctx.pA.id}`), 200, 'options').data;
      const opt = options.find((o) => o.id === ctx.contract.id);
      expect(opt && opt.isMember === true && opt.clientsCount === 3 && opt.contractNumber === `SM-${ctx.tag}`, 'member option', opt);
      const other = expectStatus(await ctx.reg.get(`/organization-contracts/options?patientId=${ctx.pB.id}`), 200, 'options B').data;
      expect(other.find((o) => o.id === ctx.contract.id)?.isMember === false, 'non-member option', other);
    }],
    ['docx client list', async () => {
      const t = ctx.tag;
      const docx = await docxFile([
        ['T/r', 'Familiyasi', 'Ismi', 'Otasining ismi', 'Telefon', 'Manzil'],
        ['1', ctx.pB.lastName, ctx.pB.firstName, '', ctx.pB.phone, ''],
        ['2', `Uchinchiyev${t}`, 'Jasur', 'Botirovich', '', ''],
        ['', '', '', '', '', ''],
        ['3', `Yangiyev${t}`, 'Akmal', 'Karimovich', '93 777 66 55', 'Toshkent sh., Yunusobod'],
      ]);
      const res = expectStatus(await ctx.mgr.upload(`/organization-contracts/${ctx.contract.id}/files`, formData({}, {
        clients: file('qo‘shimcha.docx', MIME.docx, docx),
      })), 200, 'docx upload');
      const imp = res.data.import;
      expect(imp.total === 3 && imp.created === 1 && imp.linked === 1 && imp.alreadyInList === 1 && imp.skipped === 0, 'docx counts', imp);
      expect(res.data.contract.clientsCount === 5 && res.data.contract.clientsFileName === 'qo‘shimcha.docx', 'contract after docx', res.data.contract);
      const filled = expectStatus(await ctx.mgr.get(`/patients/${ctx.yangiyevId}`), 200, 'patient').data;
      expect(filled.phone === '+998937776655' && filled.address === 'Toshkent sh., Yunusobod', 'empty phone / address filled', filled);
    }],
    ['re-upload same list → alreadyInList', async () => {
      const res = expectStatus(await ctx.mgr.upload(`/organization-contracts/${ctx.contract.id}/files`, formData({}, {
        clients: file('xodimlar.xlsx', MIME.xlsx, clientsXlsx()),
      })), 200, 're-upload');
      const imp = res.data.import;
      expect(imp.total === 5 && imp.created === 0 && imp.linked === 0 && imp.alreadyInList === 4 && imp.skipped === 1, 're-upload counts', imp);
      expect(res.data.contract.clientsCount === 5, 'no new clients', res.data.contract);
    }],
    ['namesakes: an ambiguous row is skipped with both patient codes; a phone decides', async () => {
      const twin = (phone) => ctx.mgr.post('/patients', { firstName: 'Egizak', lastName: `Ikki${ctx.tag}`, middleName: 'Smokovich', birthDate: '1990-05-01', phone });
      const a = expectStatus(await twin('+998901110001'), 201, 'twin A').data;
      const b = expectStatus(await twin('+998901110002'), 201, 'twin B').data;
      const list = xlsxFile([
        ['F.I.O', 'Telefon'],
        [`Ikki${ctx.tag} Egizak`, ''],
        [`Ikki${ctx.tag} Egizak`, '90 111 00 02'],
      ]);
      const res = expectStatus(await ctx.mgr.upload('/organization-contracts', formData(
        { contractNumber: `AMB-${ctx.tag}`, organization: `Egizaklar ${ctx.tag}` },
        { clients: file('egizaklar.xlsx', MIME.xlsx, list) },
      )), 201, 'ambiguous list');
      const imp = res.data.import;
      expect(imp.total === 2 && imp.linked === 1 && imp.skipped === 1 && imp.created === 0, 'one linked by phone, one skipped', imp);
      expect(imp.errors.length === 1 && imp.errors[0].row === 2 && imp.errors[0].message.includes(a.patientCode) && imp.errors[0].message.includes(b.patientCode), 'error names both namesakes', imp.errors);
      const clients = expectStatus(await ctx.mgr.get(`/organization-contracts/${res.data.contract.id}/clients`), 200, 'clients').data;
      expect(clients.length === 1 && clients[0].patientId === b.id, 'the phone match is linked', clients);
    }],
    ['patronymics: Botirovich ≠ existing Anvarovich (new patient), Anvar o‘g‘li = Anvarovich (linked), namesakes in one file → two patients', async () => {
      const t = ctx.tag;
      const anvarovich = expectStatus(await ctx.mgr.post('/patients', { lastName: `Karimov${t}`, firstName: 'Jasur', middleName: 'Anvarovich', birthDate: '1990-05-01' }), 201, 'existing').data;
      const list = xlsxFile([
        ['F.I.O', 'Lavozim'],
        [`Karimov${t} Jasur Botirovich`, 'Haydovchi'],
        [`Karimov${t} Jasur Anvar o‘g‘li`, 'Hisobchi'],
        [`Toshev${t} Bekzod Alisherovich`, 'Qorovul'],
        [`Toshev${t} Bekzod Ravshanovich`, 'Oshpaz'],
      ]);
      const res = expectStatus(await ctx.mgr.upload('/organization-contracts', formData(
        { contractNumber: `PAT-${t}`, organization: `Otalar ${t}` },
        { clients: file('otalar.xlsx', MIME.xlsx, list) },
      )), 201, 'patronymic list');
      const imp = res.data.import;
      expect(imp.total === 4 && imp.created === 3 && imp.linked === 1 && imp.alreadyInList === 0 && imp.skipped === 0, 'counts', imp);
      const clients = expectStatus(await ctx.mgr.get(`/organization-contracts/${res.data.contract.id}/clients?limit=50`), 200, 'clients').data;
      const middles = (last) => clients.filter((c) => c.lastName === last).map((c) => c.middleName).sort();
      expect(clients.find((c) => c.patientId === anvarovich.id)?.position === 'Hisobchi', '"Anvar o‘g‘li" linked to Anvarovich', clients);
      expect(JSON.stringify(middles(`Karimov${t}`)) === JSON.stringify(['Anvarovich', 'Botirovich']), 'Botirovich is a new patient', clients);
      expect(JSON.stringify(middles(`Toshev${t}`)) === JSON.stringify(['Alisherovich', 'Ravshanovich']), 'two Toshev Bekzod', clients);
      ctx.patronContractId = res.data.contract.id;
    }],
    ['docx: department tables with differently worded headers → every person; a table without a person header is reported', async () => {
      const t = ctx.tag;
      const docx = await docxTablesFile([
        [['№', 'F.I.O', 'Lavozim'], ['1', `Birinchi${t} Anvar Karimovich`, 'Haydovchi'], ['2', `Birinchiyeva${t} Dilnoza`, 'Hisobchi']],
        [['№', 'F.I.Sh', 'Lavozimi', 'Telefon'], ['1', `Ikkinchi${t} Bekzod`, 'Qorovul', '90 123 45 67'], ['2', `Ikkinchiyev${t} Jasur`, 'Oshpaz', '90 765 43 21']],
        [['Imzo', 'Sana'], ['Direktor', '01.01.2026']],
      ]);
      const res = expectStatus(await ctx.mgr.upload(`/organization-contracts/${ctx.patronContractId}/files`, formData({}, {
        clients: file('bo‘limlar.docx', MIME.docx, docx),
      })), 200, 'docx tables');
      const imp = res.data.import;
      expect(imp.total === 4 && imp.created === 4 && imp.skipped === 0, 'all four people', imp);
      expect(imp.errors.length === 1 && imp.errors[0].row === 7 && imp.errors[0].message.includes('3-jadval (2 qator)'), 'left-out table named', imp.errors);
      const clients = expectStatus(await ctx.mgr.get(`/organization-contracts/${ctx.patronContractId}/clients?limit=50`), 200, 'clients').data;
      const jasur = clients.find((c) => c.lastName === `Ikkinchiyev${t}`);
      expect(jasur?.position === 'Oshpaz' && jasur.phone === '+998907654321', 'second table mapped with its own columns', jasur);
    }],
    ['shared-string xlsx (one 20 000-character string in 20 000 cells) → 400 FILE_TOO_COMPLEX naming the row; API stays healthy', async () => {
      const amp = xlsxSharedStringFile('A'.repeat(20_000), 4000, 5);
      expect(amp.length < 300 * 1024, 'small file', amp.length);
      const started = Date.now();
      const res = expectStatus(await ctx.mgr.upload('/organization-contracts', formData(
        { contractNumber: `AMP-${ctx.tag}`, organization: 'Amplification' },
        { clients: file('amp.xlsx', MIME.xlsx, amp) },
      )), 400, 'amplification');
      expect(res.error?.code === 'FILE_TOO_COMPLEX' && res.error?.details?.row === 2, 'code + row', res.error);
      expect(Date.now() - started < 10_000, 'answered quickly', Date.now() - started);
      const total = xlsxSharedStringFile('A'.repeat(1_900), 4000, 5);
      const res2 = expectStatus(await ctx.mgr.upload('/patients/import?dryRun=true', formData({}, { file: file('total.xlsx', MIME.xlsx, total) })), 400, 'text budget');
      expect(res2.error?.code === 'FILE_TOO_COMPLEX', 'text budget code', res2.error);
      expectStatus(await ctx.mgr.get('/health'), 200, 'health');
      const none = expectStatus(await ctx.mgr.get(`/organization-contracts?search=AMP-${ctx.tag}`), 200, 'list').data;
      expect(none.length === 0, 'nothing created', none);
    }],
    ['uploads: a third concurrent upload → 503 PARSER_BUSY before its body is read; slots free again', async () => {
      const csv = csvFile(`F.I.O\nSekin${ctx.tag} Bemor\n`);
      const slow = [slowUpload(ctx.mgr.token, '/patients/import?dryRun=true', 'a.csv', csv), slowUpload(ctx.mgr.token, '/patients/import?dryRun=true', 'b.csv', csv)];
      await sleep(500); // both are past the guards and being received
      const third = expectStatus(await ctx.mgr.upload('/patients/import?dryRun=true', formData({}, { file: file('c.csv', MIME.csv, csv) })), 503, 'third');
      expect(third.error?.code === 'PARSER_BUSY', 'PARSER_BUSY', third.error);
      slow.forEach((u) => u.finish());
      const answers = await Promise.all(slow.map((u) => u.done));
      expect(answers.every((a) => a.status === 200 && a.body?.data?.toCreate === 1), 'slow uploads finish normally', answers);
      expectStatus(await ctx.mgr.upload('/patients/import?dryRun=true', formData({}, { file: file('d.csv', MIME.csv, csv) })), 200, 'free again');
    }],
    ['file download keeps utf-8 name', async () => {
      const res = await ctx.viewer.raw(`/organization-contracts/${ctx.contract.id}/file`);
      expect(res.status === 200, 'download status', res.status);
      const disposition = res.headers.get('content-disposition') ?? '';
      expect(disposition.startsWith('attachment;') && disposition.includes(`filename*=UTF-8''${encodeURIComponent(ctx.contractFileName).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`), 'utf-8 attachment name', disposition);
      expect(res.headers.get('x-content-type-options') === 'nosniff' && res.headers.get('content-type')?.startsWith('application/pdf'), 'nosniff + stored mime', Object.fromEntries(res.headers));
      expect(Buffer.compare(res.buffer, ctx.pdf) === 0, 'same bytes');
    }],
    ['16 MB file → 413/400', async () => {
      const big = Buffer.concat([ctx.pdf, Buffer.alloc(16 * 1024 * 1024)]);
      const res = await ctx.mgr.upload('/organization-contracts', formData(
        { contractNumber: `BIG-${ctx.tag}`, organization: 'Big' },
        { contract: file('big.pdf', MIME.pdf, big) },
      ));
      expect(res.status === 413 || res.status === 400, 'too large rejected', { status: res.status, body: res.body });
      const after = expectStatus(await ctx.mgr.get(`/organization-contracts?search=BIG-${ctx.tag}`), 200, 'list').meta.total;
      expect(after === 0, 'nothing created', after);
    }],
    ['.doc → 400', async () => {
      const res = expectStatus(await ctx.mgr.upload(`/organization-contracts/${ctx.contract.id}/files`, formData({}, {
        clients: file('eski.doc', MIME.doc, oleFile()),
      })), 400, '.doc client list');
      expect(String(res.error?.message).includes('.docx'), 'asks for .docx / Excel', res.error);
      expectStatus(await ctx.mgr.upload(`/organization-contracts/${ctx.contract.id}/files`, formData({}, {
        clients: file('list.xlsx', MIME.pdf, ctx.pdf),
      })), 400, 'pdf disguised as xlsx');
    }],
    ['update, single client add / remove', async () => {
      const upd = expectStatus(await ctx.mgr.patch(`/organization-contracts/${ctx.contract.id}`, { note: 'yangilandi', endDate: '2099-12-31' }), 200, 'patch').data;
      expect(upd.note === 'yangilandi' && upd.endDate === '2099-12-31', 'patched', upd);
      expectStatus(await ctx.mgr.patch(`/organization-contracts/${ctx.contract.id}`, { startDate: '2100-01-01' }), 400, 'start after end');
      const p = await createPatient(ctx.mgr);
      const added = expectStatus(await ctx.mgr.post(`/organization-contracts/${ctx.contract.id}/clients`, { patientId: p.id, position: 'Haydovchi' }), 201, 'add client').data;
      expect(added.patientId === p.id && added.position === 'Haydovchi', 'client row', added);
      expectStatus(await ctx.mgr.post(`/organization-contracts/${ctx.contract.id}/clients`, { patientId: p.id }), 409, 'add twice');
      expectStatus(await ctx.mgr.delete(`/organization-contracts/${ctx.contract.id}/clients/${added.id}`), 200, 'remove client');
      const detail = expectStatus(await ctx.mgr.get(`/organization-contracts/${ctx.contract.id}`), 200, 'detail').data;
      expect(detail.clientsCount === 5, 'back to 5 clients', detail);
      const audit = expectStatus(await ctx.sa.get(`/audit?module=org-contracts&entityId=${ctx.contract.id}&limit=50`), 200, 'audit').data;
      const actions = new Set(audit.map((a) => a.action));
      expect(['CREATE', 'IMPORT', 'UPDATE'].every((a) => actions.has(a)), 'audited', [...actions]);
    }],
    ['CONTRACT checkout for a non-member → 409 NOT_IN_CONTRACT_LIST', async () => {
      [ctx.pick] = await pickServices(ctx.reg, 1);
      ctx.pC = await createPatient(ctx.reg);
      const res = expectStatus(await ctx.reg.post('/registrations', checkoutBody(ctx.pC.id, ctx.contract.id)), 409, 'non-member');
      expect(res.error?.code === 'NOT_IN_CONTRACT_LIST' && res.error.message.includes(`«Smoke ${ctx.tag}» MChJ`), 'code + organization in message', res.error);
      expectStatus(await ctx.reg.post('/registrations', checkoutBody(ctx.pC.id, undefined)), 400, 'CONTRACT without contractId');
      expectStatus(await ctx.reg.post('/registrations', { ...checkoutBody(ctx.pC.id, undefined), contractNumber: ctx.contract.contractNumber }), 400, 'free contractNumber is gone');
    }],
    ['member → 201', async () => {
      const res = expectStatus(await ctx.reg.post('/registrations', checkoutBody(ctx.pA.id, ctx.contract.id)), 201, 'member');
      expect(res.data.payment.contractId === ctx.contract.id && res.data.receipt.contractNumber === ctx.contract.contractNumber, 'payment on the contract', res.data.payment);
      ctx.smPayments = 1;
    }],
    ['contract without list → any patient 201', async () => {
      ctx.open = expectStatus(await ctx.mgr.upload('/organization-contracts', formData({ contractNumber: `OPEN-${ctx.tag}`, organization: `Ochiq ${ctx.tag}` })), 201, 'open contract').data.contract;
      const res = expectStatus(await ctx.reg.post('/registrations', checkoutBody(ctx.pC.id, ctx.open.id)), 201, 'open contract checkout');
      expect(res.data.payment.contractId === ctx.open.id, 'linked', res.data.payment);
    }],
    ['inactive or expired contract → 400 CONTRACT_INACTIVE', async () => {
      expectOk(await ctx.mgr.patch(`/organization-contracts/${ctx.open.id}`, { isActive: false }), 'deactivate');
      let res = expectStatus(await ctx.reg.post('/registrations', checkoutBody(ctx.pC.id, ctx.open.id)), 400, 'inactive');
      expect(res.error?.code === 'CONTRACT_INACTIVE', 'inactive code', res.error);
      ctx.expired = expectStatus(await ctx.mgr.upload('/organization-contracts', formData({
        contractNumber: `OLD-${ctx.tag}`, organization: `Eski ${ctx.tag}`, startDate: '2020-01-01', endDate: '2020-12-31',
      })), 201, 'expired contract').data.contract;
      expect(ctx.expired.usable === false, 'not usable', ctx.expired);
      res = expectStatus(await ctx.reg.post('/registrations', checkoutBody(ctx.pC.id, ctx.expired.id)), 400, 'expired');
      expect(res.error?.code === 'CONTRACT_INACTIVE', 'expired code', res.error);
      res = expectStatus(await ctx.reg.post('/registrations', checkoutBody(ctx.pC.id, '00000000-0000-4000-8000-000000000000')), 400, 'unknown contract');
      const options = expectStatus(await ctx.reg.get('/organization-contracts/options'), 200, 'options').data.map((o) => o.id);
      expect(!options.includes(ctx.open.id) && !options.includes(ctx.expired.id) && options.includes(ctx.contract.id), 'options = usable only', options);
      expectOk(await ctx.mgr.patch(`/organization-contracts/${ctx.open.id}`, { isActive: true }), 'reactivate');
    }],
    ['new-patient checkout with listed contract → 409', async () => {
      const patient = { firstName: 'Yangi', lastName: `Bemor${ctx.tag}`, middleName: 'Smokovich', birthDate: '1990-05-01', phone: '+998901112233' };
      const listed = expectStatus(await ctx.reg.post('/registrations', { ...checkoutBody(undefined, ctx.contract.id), patient }), 409, 'new patient, listed');
      expect(listed.error?.code === 'NOT_IN_CONTRACT_LIST', 'code', listed.error);
      // patient search also matches phone digits, so compare by name
      const found = expectStatus(await ctx.reg.get(`/patients?search=Bemor${ctx.tag}&limit=100`), 200, 'search').data.filter((p) => p.lastName === `Bemor${ctx.tag}`);
      expect(found.length === 0, 'rolled back — no patient created', found);
      const open = expectStatus(await ctx.reg.post('/registrations', { ...checkoutBody(undefined, ctx.open.id), patient }), 201, 'new patient, open contract');
      expect(open.data.payment.contractId === ctx.open.id, 'open contract payment', open.data.payment);
    }],
    ['package contract with payer, non-member → 409 on create', async () => {
      const draft = (patientId, payerContractId) => ({
        patientId, diagnosis: 'Smoke: tashkilot to‘lovchi', items: [{ serviceId: ctx.pick.service.id, quantity: 1 }], payerContractId,
      });
      const res = expectStatus(await ctx.reg.post('/patient-contracts', draft(ctx.pC.id, ctx.contract.id)), 409, 'payer, non-member');
      expect(res.error?.code === 'NOT_IN_CONTRACT_LIST', 'code', res.error);
      expect(expectStatus(await ctx.reg.post('/patient-contracts', draft(ctx.pC.id, ctx.expired.id)), 400, 'expired payer').error?.code === 'CONTRACT_INACTIVE', 'expired payer code');
      expectStatus(await ctx.reg.post('/patient-contracts', { ...draft(ctx.pC.id), payerContractNumber: 'X-1' }), 400, 'free payer number is gone');
      const created = expectStatus(await ctx.reg.post('/patient-contracts', draft(ctx.pA.id, ctx.contract.id)), 201, 'payer, member').data;
      expect(created.payerContract?.id === ctx.contract.id && created.payerContract.organization === `«Smoke ${ctx.tag}» MChJ`, 'payer from the linked contract', created.payerContract);
      expect(expectStatus(await ctx.reg.patch(`/patient-contracts/${created.id}`, { payerContractId: ctx.expired.id }), 400, 'patch expired payer').error?.code === 'CONTRACT_INACTIVE', 'patch code');
      const active = expectStatus(await ctx.reg.post(`/patient-contracts/${created.id}/activate`, {}), 200, 'activate').data;
      expect(active.payment.contractId === ctx.contract.id, 'activated payment carries the payer', active.payment);
      ctx.smPayments++;
      const blocked = expectStatus(await ctx.reg.post('/patient-contracts', draft(ctx.pB.id, ctx.contract.id)), 201, 'second draft').data;
      const clientB = expectStatus(await ctx.mgr.get(`/organization-contracts/${ctx.contract.id}/clients?search=${ctx.pB.patientCode}`), 200, 'client B').data[0];
      expectStatus(await ctx.mgr.delete(`/organization-contracts/${ctx.contract.id}/clients/${clientB.id}`), 200, 'remove B from list');
      const late = expectStatus(await ctx.reg.post(`/patient-contracts/${blocked.id}/activate`, {}), 409, 'activate after removal from the list');
      expect(late.error?.code === 'NOT_IN_CONTRACT_LIST', 'activate re-checks membership', late.error);
      expectStatus(await ctx.mgr.post(`/organization-contracts/${ctx.contract.id}/clients`, { patientId: ctx.pB.id }), 201, 'B back on the list');
    }],
    ['patient search by contract number finds members, items carry orgContracts', async () => {
      // patient search also matches phone digits (the tag may contain some), so count the members among the results
      const membersOf = (list) => list.filter((p) => p.orgContracts.some((c) => c.id === ctx.contract.id));
      const res = expectStatus(await ctx.reg.get(`/patients?search=${encodeURIComponent(`SM-${ctx.tag}`)}&limit=100`), 200, 'search by number');
      const members = membersOf(res.data);
      expect(members.length === 5, 'five members', res.data.map((p) => p.lastName));
      expect(members.every((p) => p.orgContracts.some((c) => c.contractNumber === `SM-${ctx.tag}` && c.organization === `«Smoke ${ctx.tag}» MChJ`)), 'badge data', members.map((p) => p.orgContracts));
      const byOrg = expectStatus(await ctx.reg.get(`/patients?search=${encodeURIComponent(`Smoke ${ctx.tag}`)}&limit=100`), 200, 'search by organization');
      expect(membersOf(byOrg.data).length === 5, 'organization name finds the same', byOrg.meta);
      const other = expectStatus(await ctx.reg.get(`/patients?search=${ctx.pC.patientCode}&limit=100`), 200, 'non-member').data.find((p) => p.id === ctx.pC.id);
      expect(Array.isArray(other.orgContracts) && other.orgContracts.length === 0, 'non-member has no badge', other);
      const detail = expectStatus(await ctx.reg.get(`/patients/${ctx.pA.id}`), 200, 'detail').data;
      expect(detail.orgContracts.some((c) => c.id === ctx.contract.id), 'detail carries orgContracts', detail.orgContracts);
    }],
    ['GET /payments?contractId filters', async () => {
      const res = expectStatus(await ctx.reg.get(`/payments?contractId=${ctx.contract.id}&limit=50`), 200, 'payments by contract');
      expect(res.meta.total === ctx.smPayments && res.data.every((p) => p.contractId === ctx.contract.id), 'only this contract', { total: res.meta.total, expected: ctx.smPayments });
      const open = expectStatus(await ctx.reg.get(`/payments?contractId=${ctx.open.id}`), 200, 'open contract payments');
      expect(open.meta.total === 2, 'two open-contract payments', open.meta);
    }],
    ['delete contract with payments → 409 CONTRACT_HAS_PAYMENTS', async () => {
      const res = expectStatus(await ctx.mgr.delete(`/organization-contracts/${ctx.contract.id}`), 409, 'delete with payments');
      expect(res.error?.code === 'CONTRACT_HAS_PAYMENTS', 'code', res.error);
      const row = expectStatus(await ctx.mgr.get(`/organization-contracts?search=SM-${ctx.tag}`), 200, 'list').data[0];
      expect(row.paymentsCount === ctx.smPayments, 'paymentsCount', row);
      const empty = expectStatus(await ctx.mgr.upload('/organization-contracts', formData({ contractNumber: `DEL-${ctx.tag}`, organization: 'Delete me' })), 201, 'empty contract').data;
      expect(empty.import === null && empty.contract.clientsCount === 0 && empty.contract.hasFile === false, 'no files', empty);
      expectStatus(await ctx.mgr.delete(`/organization-contracts/${empty.contract.id}`), 200, 'delete without payments');
      expectStatus(await ctx.mgr.get(`/organization-contracts/${empty.contract.id}`), 404, 'deleted');
    }],
    ['CONTRACTS_VIEW-only user cannot POST (403)', async () => {
      expectStatus(await ctx.viewer.upload('/organization-contracts', formData({ contractNumber: `V-${ctx.tag}`, organization: 'X' })), 403, 'viewer create');
      expectStatus(await ctx.viewer.patch(`/organization-contracts/${ctx.contract.id}`, { note: 'x' }), 403, 'viewer patch');
      expectStatus(await ctx.viewer.upload(`/organization-contracts/${ctx.contract.id}/files`, formData({}, { clients: file('a.xlsx', MIME.xlsx, clientsXlsx()) })), 403, 'viewer files');
      expectStatus(await ctx.viewer.post(`/organization-contracts/${ctx.contract.id}/clients`, { patientId: ctx.pB.id }), 403, 'viewer add client');
      expectStatus(await ctx.viewer.delete(`/organization-contracts/${ctx.contract.id}`), 403, 'viewer delete');
      expectStatus(await ctx.reg.get('/organization-contracts?limit=1'), 200, 'registrar has CONTRACTS_VIEW');
      expectStatus(await ctx.reg.upload('/organization-contracts', formData({ contractNumber: `R-${ctx.tag}`, organization: 'X' })), 403, 'registrar create');
    }],
    ['upload LETTER with contract link → list shows it', async () => {
      ctx.letterPdf = pdfFile(`Kafolat xati ${ctx.tag}`);
      const res = expectStatus(await ctx.mgr.upload('/guarantee-letters', formData(
        { kind: 'LETTER', title: `Kafolat ${ctx.tag}`, contractId: ctx.contract.id, note: 'smoke xat' },
        { file: file(`Kafolat xati №${ctx.tag}.pdf`, MIME.pdf, ctx.letterPdf) },
      )), 201, 'upload letter');
      ctx.letter = res.data;
      expect(ctx.letter.kind === 'LETTER' && ctx.letter.title === `Kafolat ${ctx.tag}` && ctx.letter.contract?.id === ctx.contract.id, 'letter view', ctx.letter);
      expect(!('fileData' in ctx.letter) && ctx.letter.fileSize === ctx.letterPdf.length && ctx.letter.fileMime === 'application/pdf', 'file meta only', ctx.letter);
      const template = expectStatus(await ctx.mgr.upload('/guarantee-letters', formData(
        { kind: 'TEMPLATE' },
        { file: file(`Shablon ${ctx.tag}.docx`, MIME.docx, await docxFile([['Kafolat xati shabloni']])) },
      )), 201, 'upload template').data;
      expect(template.title === `Shablon ${ctx.tag}` && template.contract === null, 'title defaults to the file name', template);
      ctx.templateId = template.id;
      const letters = expectStatus(await ctx.viewer.get(`/guarantee-letters?kind=LETTER&contractId=${ctx.contract.id}`), 200, 'viewer list');
      const row = letters.data.find((l) => l.id === ctx.letter.id);
      expect(row && row.contract.contractNumber === ctx.contract.contractNumber && row.createdBy?.id && row.note === 'smoke xat', 'listed with contract', letters.data);
      expect(letters.data.every((l) => l.kind === 'LETTER'), 'kind filter', letters.data.map((l) => l.kind));
      const templates = expectStatus(await ctx.viewer.get(`/guarantee-letters?kind=TEMPLATE&search=${encodeURIComponent(`Shablon ${ctx.tag}`)}`), 200, 'templates').data;
      expect(templates.length === 1 && templates[0].id === ctx.templateId, 'search finds the template', templates);
    }],
    ['download returns same bytes', async () => {
      const res = await ctx.viewer.raw(`/guarantee-letters/${ctx.letter.id}/file`);
      expect(res.status === 200 && Buffer.compare(res.buffer, ctx.letterPdf) === 0, 'same bytes', res.status);
      const disposition = res.headers.get('content-disposition') ?? '';
      expect(disposition.startsWith('attachment;') && disposition.includes(encodeURIComponent(`Kafolat xati №${ctx.tag}.pdf`)), 'utf-8 attachment', disposition);
      expect(res.headers.get('x-content-type-options') === 'nosniff', 'nosniff');
    }],
    ['VIEW-only cannot upload (403)', async () => {
      const form = () => formData({ kind: 'LETTER' }, { file: file('x.pdf', MIME.pdf, ctx.letterPdf) });
      expectStatus(await ctx.viewer.upload('/guarantee-letters', form()), 403, 'viewer upload');
      expectStatus(await ctx.viewer.delete(`/guarantee-letters/${ctx.letter.id}`), 403, 'viewer delete');
      expectStatus(await ctx.reg.upload('/guarantee-letters', form()), 403, 'registrar (VIEW) upload');
      expectStatus(await ctx.reg.get('/guarantee-letters?limit=1'), 200, 'registrar list');
    }],
    ['.exe → 400', async () => {
      const res = expectStatus(await ctx.mgr.upload('/guarantee-letters', formData({ kind: 'LETTER' }, { file: file('setup.exe', MIME.exe, exeFile()) })), 400, '.exe');
      expect(/exe|ruxsat/i.test(String(res.error?.message)), 'type message', res.error);
      expectStatus(await ctx.mgr.upload('/guarantee-letters', formData({ kind: 'LETTER' }, { file: file('setup.pdf', MIME.pdf, exeFile()) })), 400, 'exe renamed to .pdf');
      expectStatus(await ctx.mgr.upload('/guarantee-letters', formData({ kind: 'LETTER' })), 400, 'no file');
      expectStatus(await ctx.mgr.upload('/guarantee-letters', formData({ kind: 'OTHER' }, { file: file('a.pdf', MIME.pdf, ctx.letterPdf) })), 400, 'bad kind');
      expectStatus(await ctx.mgr.upload('/guarantee-letters', formData(
        { kind: 'LETTER', contractId: '00000000-0000-4000-8000-000000000000' }, { file: file('a.pdf', MIME.pdf, ctx.letterPdf) },
      )), 400, 'unknown contract');
    }],
    ['delete a letter; deleting its contract keeps the letter (SET NULL)', async () => {
      expectStatus(await ctx.mgr.delete(`/guarantee-letters/${ctx.templateId}`), 200, 'delete template');
      expectStatus(await ctx.mgr.raw(`/guarantee-letters/${ctx.templateId}/file`).then((r) => ({ status: r.status })), 404, 'gone');
      const tmp = expectStatus(await ctx.mgr.upload('/organization-contracts', formData({ contractNumber: `GL-${ctx.tag}`, organization: 'Letter org' })), 201, 'contract').data.contract;
      const letter = expectStatus(await ctx.mgr.upload('/guarantee-letters', formData({ kind: 'LETTER', contractId: tmp.id }, { file: file('xat.pdf', MIME.pdf, ctx.letterPdf) })), 201, 'letter').data;
      expectStatus(await ctx.mgr.delete(`/organization-contracts/${tmp.id}`), 200, 'delete contract');
      const after = expectStatus(await ctx.mgr.get(`/guarantee-letters?search=${letter.title}`), 200, 'list').data.find((l) => l.id === letter.id);
      expect(after && after.contract === null, 'letter kept without contract', after);
      const audit = expectStatus(await ctx.sa.get('/audit?module=guarantee-letters&limit=20'), 200, 'audit').data.map((a) => a.action);
      expect(audit.includes('UPLOAD') && audit.includes('DELETE'), 'UPLOAD / DELETE audited', audit);
    }],
    ['patient import: dryRun does not write', async () => {
      const t = ctx.tag;
      ctx.importFile = xlsxFile([
        ['Bemorlar ro‘yxati'],
        ['Familiya', 'Ism', 'Otasining ismi', 'Telefon', 'Tug‘ilgan sana', 'Jins', 'Manzil', 'Pasport'],
        [`Imp${t}ov`, 'Sardor', 'Aliyevich', '90 700 00 01', '21.05.1990', 'Erkak', 'Samarqand sh.', 'AC1234567'],
        [`Imp${t}ova`, 'Malika', '', '998907000002', '1985', 'Ж', '', ''],
        [`Uchinchi${t}`, 'Bobur', '', '', '', '', '', ''],
        [`imp${t}ov`, 'SARDOR', '', '', '1990', '', '', ''],
        [ctx.pA.lastName, ctx.pA.firstName, '', ctx.pA.phone, '', '', '', ''],
        [`Ismsiz${t}`, '', '', '', '', '', '', ''],
      ]);
      const res = expectStatus(await ctx.mgr.upload('/patients/import?dryRun=true', formData({}, { file: file('bemorlar.xlsx', MIME.xlsx, ctx.importFile) })), 200, 'dry run');
      const r = res.data;
      expect(r.total === 6 && r.toCreate === 3 && r.duplicatesInDb === 1 && r.duplicatesInFile === 1 && r.skipped === 1, 'dry-run counts', r);
      expect(r.preview.length === 3 && r.created === undefined, 'preview', r);
      // every row that is not created is listed: repeats, existing patients, skipped rows
      expect(r.errors.length === 3 && r.errors.map((e) => e.row).join() === '6,7,8', 'errors by row', r.errors);
      expect(r.errors[0].message === 'Faylda takror — 3-qator bilan birlashtirildi', 'in-file repeat', r.errors[0]);
      expect(r.errors[1].message === `Bazada bor (${ctx.pA.patientCode}) — qo‘shilmaydi`, 'existing patient', r.errors[1]);
      expect(r.columns.last === 'Familiya' && r.columns.first === 'Ism' && r.columns.gender === 'Jins' && r.columns.passport === 'Pasport', 'columns', r.columns);
      const sardor = r.preview.find((p) => p.firstName === 'Sardor');
      expect(sardor.phone === '+998907000001' && sardor.birthDate === '1990-05-21' && sardor.gender === 'MALE' && sardor.middleName === 'Aliyevich', 'normalized draft', sardor);
      const malika = r.preview.find((p) => p.firstName === 'Malika');
      expect(malika.birthDate === null && malika.birthYear === 1985 && malika.gender === 'FEMALE' && malika.phone === '+998907000002', 'year only (D11)', malika);
      // patient search also matches phone digits, so compare by surname
      ctx.imported = async () =>
        expectStatus(await ctx.mgr.get(`/patients?search=Imp${t}&limit=100`), 200, 'search').data.filter((p) => p.lastName.toLowerCase().startsWith(`imp${t}`));
      expect((await ctx.imported()).length === 0, 'nothing written');
      expectStatus(await ctx.mgr.upload('/patients/import', formData({}, { file: file('bemorlar.xlsx', MIME.xlsx, ctx.importFile) })), 200, 'no dryRun param = preview');
      expect((await ctx.imported()).length === 0, 'default is a dry run');
    }],
    ['patient import: commit creates toCreate patients', async () => {
      const r = expectStatus(await ctx.mgr.upload('/patients/import?dryRun=false', formData({}, { file: file('bemorlar.xlsx', MIME.xlsx, ctx.importFile) })), 200, 'commit').data;
      expect(r.created === 3 && r.toCreate === 3, 'created', r);
      const found = await ctx.imported();
      expect(found.length === 2, 'Importov + Importova', found.map((p) => p.lastName));
      const sardor = found.find((p) => p.firstName === 'Sardor');
      expect(sardor.passport === 'AC1234567' && sardor.address === 'Samarqand sh.' && /^P-\d+$/.test(sardor.patientCode), 'stored fields', sardor);
      ctx.importedId = sardor.id;
      const audit = expectStatus(await ctx.sa.get('/audit?module=patients&action=IMPORT&limit=5'), 200, 'audit').data;
      expect(audit.some((a) => a.newValue?.created === 3), 'IMPORT audited with counts', audit.map((a) => a.newValue));
    }],
    ['patient import: second import → all duplicates', async () => {
      const r = expectStatus(await ctx.mgr.upload('/patients/import?dryRun=false', formData({}, { file: file('bemorlar.xlsx', MIME.xlsx, ctx.importFile) })), 200, 'again').data;
      expect(r.created === 0 && r.toCreate === 0 && r.duplicatesInDb === 5 && r.duplicatesInFile === 0 && r.skipped === 1, 'all duplicates', r);
      expect(r.errors.length === 6 && r.errors.filter((e) => e.message.startsWith('Bazada bor (P-')).length === 5, 'duplicate rows listed', r.errors);
      const csv = csvFile(`F.I.O;Telefon\n${`Imp${ctx.tag}ov`} Sardor;+998 90 700 00 01\nCsvov${ctx.tag} Aziz;\n`);
      const c = expectStatus(await ctx.mgr.upload('/patients/import?dryRun=true', formData({}, { file: file('a.csv', MIME.csv, csv) })), 200, 'csv').data;
      expect(c.total === 2 && c.duplicatesInDb === 1 && c.toCreate === 1, 'csv with full-name column', c);
    }],
    ['patient import: patronymics decide between namesakes (Botirovich new, Anvar o‘g‘li = Anvarovich, Sobirovich = Sobir o‘g‘li)', async () => {
      const t = ctx.tag;
      const existing = expectStatus(await ctx.mgr.post('/patients', { lastName: `Patron${t}ov`, firstName: 'Jasur', middleName: 'Anvarovich', birthDate: '1990-05-01' }), 201, 'existing').data;
      const list = xlsxFile([
        ['Familiya', 'Ism', 'Otasining ismi'],
        [`Patron${t}ov`, 'Jasur', 'Botirovich'],
        [`Patron${t}ov`, 'Jasur', 'Anvar o‘g‘li'],
        [`Patron${t}ov`, 'Jasur', 'Sobirovich'],
        [`Patron${t}ov`, 'Jasur', "Sobir o'g'li"],
      ]);
      const r = expectStatus(await ctx.mgr.upload('/patients/import?dryRun=false', formData({}, { file: file('otalar.xlsx', MIME.xlsx, list) })), 200, 'import').data;
      expect(r.total === 4 && r.created === 2 && r.duplicatesInDb === 1 && r.duplicatesInFile === 1, 'counts', r);
      expect(r.errors.length === 2 && r.errors[0].row === 3 && r.errors[0].message.includes(existing.patientCode) && r.errors[1].row === 5 && r.errors[1].message.includes('4-qator'), 'rows listed', r.errors);
      const found = expectStatus(await ctx.mgr.get(`/patients?search=Patron${t}&limit=20`), 200, 'search').data.filter((p) => p.lastName === `Patron${t}ov`);
      expect(found.map((p) => p.middleName).sort().join() === 'Anvarovich,Botirovich,Sobirovich', 'three Jasurs', found.map((p) => p.middleName));
    }],
    ['patient import CSV: NUL bytes after the first 4 KB are dropped (commit 200, not 500); an unclosed quote → 400 naming the row', async () => {
      const t = ctx.tag;
      const filler = Array.from({ length: 200 }, (_, i) => `Nulfill${t}ov Bemor${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`).join('\n');
      const csv = csvFile(`F.I.O\n${filler}\nNul\u0000${t}ov Ja\u0000sur\n`);
      expect(csv.indexOf(0) > 4096, 'NUL past the binary sniff window', csv.indexOf(0));
      const r = expectStatus(await ctx.mgr.upload('/patients/import?dryRun=false', formData({}, { file: file('nul.csv', MIME.csv, csv) })), 200, 'commit with NUL').data;
      expect(r.created === 201, 'all rows created', r);
      // the search also matches phone digits, so compare by surname
      const found = expectStatus(await ctx.mgr.get(`/patients?search=Nul${t}ov&limit=20`), 200, 'search').data.filter((p) => p.lastName.startsWith('Nul'));
      expect(found.length === 1 && found[0].lastName === `Nul${t}ov` && found[0].firstName === 'Jasur', 'stored without NUL', found);
      const quote = csvFile(`F.I.O;Telefon\nAliyev Anvar;901\n"Karimova Dilnoza;902\n${'Ism Familiya;904\n'.repeat(800)}`);
      const bad = expectStatus(await ctx.mgr.upload('/patients/import?dryRun=true', formData({}, { file: file('quote.csv', MIME.csv, quote) })), 400, 'unclosed quote');
      expect(bad.error?.code === 'FILE_TOO_COMPLEX' && bad.error?.details?.row === 3 && String(bad.error?.message).includes('3-qatorda'), 'row number in the 400', bad.error);
    }],
    ['patient import: limits and permissions', async () => {
      const rows = [['F.I.O'], ...Array.from({ length: 5001 }, (_, i) => [`Katta${ctx.tag} Bemor${String.fromCharCode(97 + (i % 26))}`])];
      const big = expectStatus(await ctx.mgr.upload('/patients/import?dryRun=true', formData({}, { file: file('katta.xlsx', MIME.xlsx, xlsxFile(rows)) })), 400, '> 5000 rows');
      expect(String(big.error?.message).includes('5000'), 'row limit message', big.error);
      expectStatus(await ctx.mgr.upload('/patients/import?dryRun=true', formData({}, { file: file('a.pdf', MIME.pdf, ctx.pdf) })), 400, 'pdf');
      expectStatus(await ctx.mgr.upload('/patients/import?dryRun=true', formData({}, { file: file('a.docx', MIME.docx, await docxFile([['F.I.O'], ['Aliyev Anvar']])) })), 400, 'docx is not an import format');
      expectStatus(await ctx.reg.upload('/patients/import?dryRun=true', formData({}, { file: file('bemorlar.xlsx', MIME.xlsx, ctx.importFile) })), 403, 'registrar import');
      expectStatus(await ctx.reg.delete(`/patients/${ctx.importedId}`), 403, 'registrar delete');
    }],
    ['delete patient with history → 409 PATIENT_HAS_HISTORY', async () => {
      const res = expectStatus(await ctx.mgr.delete(`/patients/${ctx.pA.id}`), 409, 'with payments');
      expect(res.error?.code === 'PATIENT_HAS_HISTORY', 'code', res.error);
      expectStatus(await ctx.mgr.get(`/patients/${ctx.pA.id}`), 200, 'still there');
    }],
    ['delete fresh imported patient → 200', async () => {
      expectStatus(await ctx.mgr.delete(`/patients/${ctx.importedId}`), 200, 'delete imported');
      expectStatus(await ctx.mgr.get(`/patients/${ctx.importedId}`), 404, 'gone');
      const before = expectStatus(await ctx.mgr.get(`/organization-contracts/${ctx.contract.id}`), 200, 'contract').data.clientsCount;
      const listed = expectStatus(await ctx.mgr.get(`/organization-contracts/${ctx.contract.id}/clients?search=Uchinchiyev${ctx.tag}`), 200, 'listed').data[0];
      expectStatus(await ctx.mgr.delete(`/patients/${listed.patientId}`), 200, 'delete a listed patient without history');
      const after = expectStatus(await ctx.mgr.get(`/organization-contracts/${ctx.contract.id}`), 200, 'contract').data.clientsCount;
      expect(after === before - 1, 'list row removed with the patient (cascade)', { before, after });
      const audit = expectStatus(await ctx.sa.get(`/audit?module=patients&entityId=${ctx.importedId}&limit=5`), 200, 'audit').data;
      expect(audit.some((a) => a.action === 'DELETE' && a.oldValue?.patientCode), 'DELETE audited with a snapshot', audit);
    }],
    ['cleanup: viewer account and role', async () => {
      expectOk(await ctx.sa.delete(`/users/${ctx.viewerId}`), 'deactivate viewer');
      expectOk(await ctx.sa.delete(`/roles/${ctx.viewerRoleId}`), 'delete viewer role');
    }],
  ],
  ctx,
);
