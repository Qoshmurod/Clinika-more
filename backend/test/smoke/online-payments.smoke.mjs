// Payme and Click callbacks against a running API. Start the backend with these test values (nothing leaves the machine):
//   PAYME_MERCHANT_ID=m1 PAYME_TEST_KEY=payme-test PAYME_TEST_MODE=true CLICK_MERCHANT_ID=1 CLICK_SERVICE_ID=22 CLICK_SECRET_KEY=click-test
// Add PAYME_FISCAL=true to both the backend and this script to check the fiscal receipt items too.
import { createHash, randomUUID } from 'node:crypto';
import { API, createPatient, expect, expectStatus, pickServices, registrar, runScenarios, superAdmin } from './lib.mjs';

const PAYME_KEY = process.env.PAYME_TEST_KEY ?? 'payme-test';
const CLICK_KEY = process.env.CLICK_SECRET_KEY ?? 'click-test';
const SERVICE_ID = process.env.CLICK_SERVICE_ID ?? '22';
const FISCAL = process.env.PAYME_FISCAL === 'true';
const ctx = {};
const externalId = () => randomUUID().replaceAll('-', '').slice(0, 24);
const clickId = () => String(Date.now()) + Math.floor(Math.random() * 1000);

async function payme(method, params, key = PAYME_KEY) {
  const res = await fetch(`${API}/pay/payme`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/json; charset=UTF-8', Authorization: `Basic ${Buffer.from(`Paycom:${key}`).toString('base64')}` },
    body: JSON.stringify({ id: 7, method, params }),
  });
  expect(res.status === 200, 'Payme always gets HTTP 200', res.status);
  const body = await res.json();
  expect(body.id === 7, 'the request id comes back', body);
  return body;
}
const code = (body) => body.error?.code;

async function click(step, { trans, order, amount, prepareId, error = '0', key = CLICK_KEY }) {
  const action = step === 'prepare' ? '0' : '1';
  const time = '2026-12-22 10:00:00';
  const sign = createHash('md5').update(`${trans}${SERVICE_ID}${key}${order}${prepareId ?? ''}${amount}${action}${time}`).digest('hex');
  const form = new URLSearchParams({ click_trans_id: trans, service_id: SERVICE_ID, click_paydoc_id: '1', merchant_trans_id: order, amount, action, error, error_note: '', sign_time: time, sign_string: sign });
  if (prepareId !== undefined) form.set('merchant_prepare_id', String(prepareId));
  const res = await fetch(`${API}/pay/click/${step}`, { method: 'POST', body: form });
  expect(res.status === 200, 'Click always gets HTTP 200', res.status);
  return res.json();
}

/** A new unpaid payment with its order number. */
async function unpaid() {
  const body = {
    idempotencyKey: randomUUID(),
    patientId: ctx.patient.id,
    items: ctx.picks.map((p) => ({ serviceId: p.service.id, doctorId: p.doctor.id })),
    method: 'CASH',
    paidAmount: 0,
  };
  const payment = expectStatus(await ctx.reg.post('/registrations', body), 201, 'checkout').data.payment;
  const links = expectStatus(await ctx.reg.post(`/payments/${payment.id}/online/links`), 200, 'links').data;
  const url = links.find((l) => l.provider === 'PAYME').url;
  const order = /ac\.order_id=(\d+)/.exec(Buffer.from(url.split('/').pop(), 'base64').toString())[1];
  return { id: payment.id, total: payment.totalAmount, tiyin: payment.totalAmount * 100, order, links };
}
const load = async (id) => expectStatus(await ctx.admin.get(`/payments/${id}`), 200, 'payment').data;

await runScenarios(
  'Online payments',
  [
    ['fixtures', async () => {
      ctx.reg = await registrar();
      ctx.admin = await superAdmin();
      ctx.patient = await createPatient(ctx.reg);
      ctx.picks = await pickServices(ctx.reg, 2);
    }],
    ['fiscal codes of a service are checked and saved', async () => {
      const codes = (fiscalCode, fiscalPackageCode) => (p) => ctx.admin.patch(`/services/${p.service.id}`, { fiscalCode, fiscalPackageCode });
      expect((await codes('123', '1')(ctx.picks[0])).status === 400, 'a short code is refused');
      for (const p of ctx.picks) expectStatus(await codes(null, null)(p), 200, 'cleared');
      if (FISCAL) {
        const refused = await unpaid().catch((e) => e);
        expect(String(refused.message).includes('ONLINE_FISCAL_CODES_MISSING'), 'no link without codes', String(refused.message));
      }
      for (const p of ctx.picks) expect(expectStatus(await codes('10101001001000000', '1234567')(p), 200, 'saved').data.fiscalCode === '10101001001000000', 'code');
    }],
    ['links carry the same random order number and the amount left', async () => {
      const p = (ctx.p = await unpaid());
      expect(/^\d{10}$/.test(p.order), 'order number', p.order);
      const clickUrl = new URL(p.links.find((l) => l.provider === 'CLICK').url);
      expect(clickUrl.searchParams.get('transaction_param') === p.order && Number(clickUrl.searchParams.get('amount')) === p.total, 'click link', clickUrl.href);
    }],
    ['Payme: wrong key, amount, order and method are refused', async () => {
      const { order, tiyin } = ctx.p;
      expect(code(await payme('CheckPerformTransaction', { amount: tiyin, account: { order_id: order } }, 'wrong')) === -32504, 'wrong key');
      expect(code(await payme('CheckPerformTransaction', { amount: tiyin - 100, account: { order_id: order } })) === -31001, 'wrong amount');
      const missing = await payme('CheckPerformTransaction', { amount: tiyin, account: { order_id: '1' } });
      expect(code(missing) === -31050 && missing.error.data === 'order_id' && missing.error.message.uz, 'unknown order', missing);
      expect(code(await payme('Nope', {})) === -32601, 'unknown method');
      expect(code(await payme('PerformTransaction', { id: 'missing' })) === -31003, 'unknown transaction');
    }],
    ['Payme: create is repeatable, holds the payment and refuses a second transaction', async () => {
      const { id, order, tiyin } = ctx.p;
      const { result } = await payme('CheckPerformTransaction', { amount: tiyin, account: { order_id: order } });
      expect(result?.allow === true, 'allowed');
      if (FISCAL) {
        const { items, receipt_type: type } = result.detail;
        expect(type === 0 && items.length === 2 && items.reduce((s, i) => s + i.price * i.count, 0) === tiyin && items.every((i) => i.code.length === 17 && i.package_code), 'items add up', result);
      } else expect(!('detail' in result), 'no items while fiscal receipts are off', result);
      ctx.tx = externalId();
      ctx.time = Date.now();
      const params = { id: ctx.tx, time: ctx.time, amount: tiyin, account: { order_id: order } };
      const [a, b] = await Promise.all([payme('CreateTransaction', params), payme('CreateTransaction', params)]);
      expect(a.result?.state === 1 && JSON.stringify(a) === JSON.stringify(b), 'parallel repeats answer the same', [a, b]);
      expect(code(await payme('CreateTransaction', { ...params, id: externalId() })) === -31008, 'second transaction');
      const pay = await ctx.reg.post(`/payments/${id}/pay`, { amount: 1000, method: 'CASH' });
      expect(pay.status === 409 && pay.error.code === 'ONLINE_PAYMENT_PENDING', 'the desk waits', pay.body);
      const cancel = await ctx.reg.post(`/payments/${id}/cancel`, { reason: 'smoke' });
      expect(cancel.error?.code === 'ONLINE_PAYMENT_PENDING', 'no cancel meanwhile', cancel.body);
    }],
    ['Payme: perform books the money once', async () => {
      const replies = await Promise.all([1, 2, 3].map(() => payme('PerformTransaction', { id: ctx.tx })));
      expect(replies.every((r) => r.result?.state === 2 && r.result.perform_time === replies[0].result.perform_time), 'same answer', replies);
      const p = await load(ctx.p.id);
      expect(p.status === 'PAID' && p.paidAmount === ctx.p.total && p.transactions.length === 1 && p.transactions[0].method === 'CARD' && p.method === 'CARD', 'one CARD movement', p);
      expect(code(await payme('CheckPerformTransaction', { amount: ctx.p.tiyin, account: { order_id: ctx.p.order } })) === -31051, 'already paid');
    }],
    ['Payme: the fiscal receipt is stored once and printed', async () => {
      const data = { receipt_id: 121, status_code: 0, message: 'accepted', terminal_id: 'EP000000000025', fiscal_sign: '800031554082', qr_code_url: 'https://ofd.soliq.uz/check?t=EP000000000025&r=121', date: '20261222101500' };
      const set = (o) => payme('SetFiscalData', { id: ctx.tx, type: 'PERFORM', fiscal_data: data, ...o });
      expect(code(await set({ id: 'missing' })) === -32001, 'unknown receipt');
      const bad = await set({ type: 'X' });
      expect(code(bad) === -32602 && bad.error.message === 'type', 'bad parameter', bad);
      for (const r of await Promise.all([set(), set()])) expect(r.result?.success === true, 'accepted', r);
      const view = expectStatus(await ctx.reg.get(`/payments/${ctx.p.id}/online`), 200, 'view').data;
      expect(view.transactions[0].fiscal.length === 1 && view.transactions[0].fiscal[0].fiscalSign === '800031554082', 'one receipt', view);
      const receipt = expectStatus(await ctx.reg.get(`/payments/${ctx.p.id}/receipt`), 200, 'receipt').data;
      expect(receipt.fiscal.length === 1 && receipt.fiscal[0].qr.startsWith('data:image/png'), 'on the receipt', receipt.fiscal);
    }],
    ['Payme money is not edited, deleted or refunded at the desk', async () => {
      const del = await ctx.admin.delete(`/payments/${ctx.p.id}`, { reason: 'smoke' });
      expect(del.error?.code === 'ONLINE_PAYMENT_LOCKED', 'delete', del.body);
      const edit = await ctx.admin.patch(`/payments/${ctx.p.id}`, { method: 'CASH', reason: 'smoke' });
      expect(edit.error?.code === 'ONLINE_PAYMENT_LOCKED', 'edit', edit.body);
      const refund = await ctx.admin.post(`/payments/${ctx.p.id}/refund`, { reason: 'smoke' });
      expect(refund.error?.code === 'ONLINE_REFUND_AT_PROVIDER', 'refund', refund.body);
    }],
    ['Payme: cancel after perform is one refund', async () => {
      const [a, b] = await Promise.all([payme('CancelTransaction', { id: ctx.tx, reason: 5 }), payme('CancelTransaction', { id: ctx.tx, reason: 5 })]);
      expect(a.result?.state === -2 && a.result.cancel_time === b.result?.cancel_time, 'refunded', [a, b]);
      const p = await load(ctx.p.id);
      expect(p.status === 'REFUNDED' && p.refundedAmount === ctx.p.total && p.transactions.length === 2, 'one refund movement', p);
      expect(p.queueTickets.every((t) => t.status === 'CANCELLED'), 'tickets cancelled', p.queueTickets);
      const check = (await payme('CheckTransaction', { id: ctx.tx })).result;
      expect(check.state === -2 && check.reason === 5 && check.perform_time > 0 && check.cancel_time > 0, 'check', check);
      const list = (await payme('GetStatement', { from: ctx.time, to: ctx.time })).result.transactions;
      const row = list.find((t) => t.id === ctx.tx);
      expect(row?.time === ctx.time && row.account.order_id === ctx.p.order && row.amount === ctx.p.tiyin, 'statement', list);
    }],
    ['a released attempt cannot be performed and the desk takes the money', async () => {
      const p = await unpaid();
      const id = externalId();
      await payme('CreateTransaction', { id, time: Date.now(), amount: p.tiyin, account: { order_id: p.order } });
      const view = expectStatus(await ctx.reg.get(`/payments/${p.id}/online`), 200, 'view').data;
      expect(view.blocked === 'PENDING' && view.transactions.length === 1, 'pending', view);
      const path = `/payments/${p.id}/online/${view.transactions[0].id}/release`;
      expect(expectStatus(await ctx.reg.post(path), 200, 'release').data.blocked === null, 'free again');
      expect((await ctx.reg.post(path)).status === 409, 'released once');
      expect(code(await payme('PerformTransaction', { id })) === -31008, 'perform refused');
      expectStatus(await ctx.reg.post(`/payments/${p.id}/pay`, { amount: p.total, method: 'CASH' }), 200, 'cash');
    }],
    ['Payme: a create older than 12 hours is refused', async () => {
      const p = await unpaid();
      expect(code(await payme('CreateTransaction', { id: externalId(), time: Date.now() - 43_200_001, amount: p.tiyin, account: { order_id: p.order } })) === -31008, 'too old');
    }],
    ['Click: signature, order and amount are checked', async () => {
      const p = (ctx.c = { ...(await unpaid()), trans: clickId() });
      p.amount = p.total.toFixed(2);
      expect((await click('prepare', { ...p, key: 'wrong' })).error === -1, 'signature');
      expect((await click('prepare', { ...p, order: '1' })).error === -5, 'order');
      expect((await click('prepare', { ...p, amount: '1.00' })).error === -2, 'amount');
    }],
    ['Click: prepare and complete book the money once', async () => {
      const p = ctx.c;
      const [a, b] = await Promise.all([click('prepare', p), click('prepare', p)]);
      expect(a.error === 0 && a.merchant_prepare_id > 0 && a.merchant_prepare_id === b.merchant_prepare_id, 'prepare', [a, b]);
      expect((await click('complete', { ...p, prepareId: a.merchant_prepare_id + 1 })).error === -6, 'wrong prepare id');
      const done = await Promise.all([1, 2].map(() => click('complete', { ...p, prepareId: a.merchant_prepare_id })));
      expect(done.map((d) => d.error).sort((x, y) => x - y).join() === '-4,0', 'one success, one already paid', done);
      const paid = await load(p.id);
      expect(paid.status === 'PAID' && paid.transactions.length === 1, 'one movement', paid);
    }],
    ['Click money refunded at the desk (Click has no refund callback)', async () => {
      expect(expectStatus(await ctx.admin.post(`/payments/${ctx.c.id}/refund`, { reason: 'smoke' }), 200, 'refund').data.status === 'REFUNDED', 'refunded');
    }],
    ['Click: a failed charge cancels the attempt', async () => {
      const p = { ...(await unpaid()), trans: clickId() };
      p.amount = String(p.total);
      const { merchant_prepare_id: prepareId } = await click('prepare', p);
      expect((await click('complete', { ...p, prepareId, error: '-5017' })).error === -9, 'cancelled');
      expect((await click('complete', { ...p, prepareId })).error === -9, 'stays cancelled');
      expect((await load(p.id)).status === 'UNPAID', 'nothing booked');
    }],
  ],
  ctx,
);
