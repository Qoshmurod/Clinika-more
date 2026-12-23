// Authenticator app: set-up, sign-in, replay, recovery codes, locks, mandatory roles, reset.
//   node test/smoke/two-factor.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1; run the API with LOGIN_THROTTLE_LIMIT=1000)
import { createHmac } from 'node:crypto';
import { io } from 'socket.io-client';
import { API, asUser, client, expect, expectOk, expectStatus, runScenarios, sql, superAdmin, uid } from './lib.mjs';

const PASSWORD = 'Smoke-Pass-2026!';
const ctx = { cleanup: [] };
let ipCounter = 0;
const newIp = () => `10.77.${Math.floor(Math.random() * 250)}.${++ipCounter}`;

const fromBase32 = (text) => {
  let bits = '';
  for (const c of text.replace(/\s/g, '')) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
};
const codeOf = (key, steps = 0) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + steps));
  const mac = createHmac('sha1', fromBase32(key)).update(counter).digest();
  return String((mac.readUInt32BE(mac.at(-1) & 15) & 0x7fffffff) % 1e6).padStart(6, '0');
};
const wrongOf = (key) => {
  const near = [-2, -1, 0, 1, 2].map((d) => codeOf(key, d));
  return ['000000', '111111', '222222', '333333', '444444', '555555'].find((c) => !near.includes(c));
};

/** Request with its own address and refresh cookie. */
const call = async (path, { body = {}, ip = newIp(), cookie, token } = {}) => {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...(cookie ? { cookie } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  return { status: res.status, headers: res.headers, body: json, data: json.data, error: json.error, cookie: res.headers.get('set-cookie')?.split(';')[0] };
};
const signIn = (login, ip) => call('/auth/login', { body: { login, password: PASSWORD }, ip });
const verify = (challengeId, code, ip) => call('/auth/login/verify', { body: { challengeId, code }, ip });
const forgetStep = (user) => sql('UPDATE user_two_factor SET last_used_step = NULL WHERE user_id = $1', [user.id]);

const staff = async (extra = {}) => {
  const login = `tfa${uid()}`;
  const user = expectStatus(await ctx.sa.post('/users', { login, password: PASSWORD, role: 'STAFF', firstName: 'Tfa', lastName: 'Smoke', ...extra }), 201, 'staff').data;
  ctx.cleanup.push(() => ctx.sa.delete(`/users/${user.id}`));
  return { ...user, login };
};
/** Signs in and connects an app → { key, codes, token, cookie }. */
const connect = async (user) => {
  const session = expectStatus(await signIn(user.login), 200, 'login');
  const setup = expectStatus(await call('/auth/two-factor/start', { body: { password: PASSWORD }, token: session.data.accessToken }), 200, 'start');
  const done = expectStatus(await call('/auth/two-factor/enable', { body: { code: codeOf(setup.data.key) }, token: session.data.accessToken, cookie: session.cookie }), 200, 'enable');
  return { before: session, setup, key: setup.data.key, codes: done.data.recoveryCodes, token: done.data.session.accessToken, cookie: done.cookie, done };
};
const setPolicy = async (accountTypes, roleIds = []) => expectStatus(await ctx.sa.put('/two-factor/policy', { accountTypes, roleIds }), 200, 'policy').data;

const scenarios = [
  ['off by default: nobody has to use it, login stays one step', async () => {
    const policy = expectStatus(await ctx.sa.get('/two-factor/policy'), 200, 'policy').data;
    expect(!policy.accountTypes.length && !policy.roleIds.length, 'policy is empty', policy);
    ctx.user = await staff();
    const res = expectStatus(await signIn(ctx.user.login), 200, 'login');
    expect(res.data.accessToken && !res.data.user.mustSetupTwoFactor, 'plain login', res.data);
  }],
  ['set-up needs the password and a right code; the secret is never stored open', async () => {
    const session = (await signIn(ctx.user.login)).data.accessToken;
    const bad = expectStatus(await call('/auth/two-factor/start', { body: { password: 'nope' }, token: session }), 403, 'wrong password');
    expect(bad.error.code === 'PASSWORD_INVALID', 'code', bad.error);
    expectStatus(await call('/auth/two-factor/enable', { body: { code: '123456' }, token: session }), 400, 'enable before start');
    const start = expectStatus(await call('/auth/two-factor/start', { body: { password: PASSWORD }, token: session }), 200, 'start');
    expect(start.data.qr.startsWith('data:image/png;base64,'), 'QR is drawn here');
    expect(start.headers.get('cache-control') === 'no-store', 'secret is not cached', start.headers.get('cache-control'));
    const wrong = expectStatus(await call('/auth/two-factor/enable', { body: { code: wrongOf(start.data.key) }, token: session }), 400, 'wrong code');
    expect(wrong.error.code === 'TWO_FACTOR_INVALID', 'code', wrong.error);
    const drift = expectStatus(await call('/auth/two-factor/enable', { body: { code: codeOf(start.data.key, 20) }, token: session }), 400, 'phone 10 minutes ahead');
    expect(drift.error.code === 'TWO_FACTOR_CLOCK' && drift.error.details.minutes === 10, 'clock hint', drift.error);
    const still = expectStatus(await signIn(ctx.user.login), 200, 'login');
    expect(still.data.accessToken, 'an unconfirmed app changes nothing');
  }],
  ['connecting ends the other sessions and keeps this one', async () => {
    const other = expectStatus(await signIn(ctx.user.login), 200, 'other session');
    ctx.app = await connect(ctx.user);
    expect(ctx.app.codes.length === 10, 'ten recovery codes');
    const [row] = await sql('SELECT secret FROM user_two_factor WHERE user_id = $1', [ctx.user.id]);
    expect(!row.secret.includes(ctx.app.key.replace(/\s/g, '')) && row.secret.startsWith('v1.'), 'secret is encrypted');
    const hashes = await sql('SELECT code_hash FROM user_recovery_codes WHERE user_id = $1', [ctx.user.id]);
    expect(hashes.length === 10 && hashes.every((h) => /^[0-9a-f]{64}$/.test(h.code_hash)), 'only hashes of the codes');
    expectStatus(await client(other.data.accessToken).get('/auth/me'), 401, 'old access token');
    expectStatus(await client(ctx.app.before.data.accessToken).get('/auth/me'), 401, 'the token before the set-up');
    expectStatus(await call('/auth/refresh', { cookie: other.cookie }), 401, 'old refresh token');
    const me = expectStatus(await client(ctx.app.token).get('/auth/me'), 200, 'this session goes on').data;
    expect(me.twoFactorEnabled === true, 'flag', me.twoFactorEnabled);
    expectStatus(await call('/auth/refresh', { cookie: ctx.app.cookie }), 200, 'and can refresh, also after an ended session was presented');
  }],
  ['the password alone gives no token', async () => {
    const res = expectStatus(await signIn(ctx.user.login), 200, 'login');
    expect(res.data.twoFactorRequired && res.data.method === 'APP' && !res.data.accessToken && !res.cookie, 'challenge only', res.data);
    expect(!res.data.telegramAvailable, 'Telegram is for the super admin');
    expectStatus(await call('/auth/login/telegram', { body: { challengeId: res.data.challengeId } }), 401, 'no Telegram way for staff');
    ctx.challenge = res.data.challengeId;
  }],
  ['a code works once, also when two requests race', async () => {
    await forgetStep(ctx.user);
    const code = codeOf(ctx.app.key);
    const second = expectStatus(await signIn(ctx.user.login), 200, 'login').data.challengeId;
    expectStatus(await verify(ctx.challenge, code), 401, 'a newer login replaces the older one');
    const race = await Promise.all([verify(second, code), verify(second, code), verify(second, code)]);
    expect(race.filter((r) => r.status === 200).length === 1, 'one of three', race.map((r) => r.status));
    const third = expectStatus(await signIn(ctx.user.login), 200, 'login').data.challengeId;
    const replay = expectStatus(await verify(third, code), 401, 'replay');
    expect(replay.error.code === 'TWO_FACTOR_REUSED', 'code', replay.error);
    expectStatus(await verify(third, codeOf(ctx.app.key, 1)), 200, 'the next code');
  }],
  ['a fast server clock that was put right does not lock the person out', async () => {
    await sql('UPDATE user_two_factor SET last_used_step = $2 WHERE user_id = $1', [ctx.user.id, Math.floor(Date.now() / 30_000) + 5000]);
    const id = expectStatus(await signIn(ctx.user.login), 200, 'login').data.challengeId;
    expectStatus(await verify(id, codeOf(ctx.app.key)), 200, 'code');
  }],
  ['a recovery code works once and is audited', async () => {
    const [code] = ctx.app.codes;
    const id = expectStatus(await signIn(ctx.user.login), 200, 'login').data.challengeId;
    const session = expectStatus(await verify(id, code.toLowerCase()), 200, 'recovery code').data;
    const again = expectStatus(await signIn(ctx.user.login), 200, 'login').data.challengeId;
    expectStatus(await verify(again, code), 401, 'second use');
    const status = expectStatus(await client(session.accessToken).get('/auth/two-factor'), 200, 'status').data;
    expect(status.enabled && status.recoveryCodesLeft === 9, 'nine left', status);
    const rows = await sql(`SELECT description FROM audit_logs WHERE user_id = $1 AND description LIKE '%recovery code'`, [ctx.user.id]);
    expect(rows.length === 1, 'audit', rows);
  }],
  ['wrong codes lock the login like wrong passwords, at the password step too', async () => {
    const ip = newIp();
    const id = expectStatus(await signIn(ctx.user.login, ip), 200, 'login').data.challengeId;
    const wrong = wrongOf(ctx.app.key);
    for (let i = 0; i < 4; i++) expectStatus(await verify(id, wrong, ip), 401, `wrong ${i + 1}`);
    const locked = expectStatus(await verify(id, wrong, ip), 429, 'fifth');
    expect(locked.error.code === 'LOGIN_LOCKED', 'code', locked.error);
    expectStatus(await signIn(ctx.user.login, ip), 429, 'password step is locked too');
    expectStatus(await verify(id, codeOf(ctx.app.key)), 401, 'the challenge is used up');
  }],
  ['twenty wrong codes in a day stop app codes, a recovery code still works', async () => {
    await sql(`UPDATE login_history SET login_at = login_at - interval '3 hours' WHERE login_attempt = $1`, [ctx.user.login]);
    await sql(
      `INSERT INTO login_history (user_id, login_attempt, success, failure_reason, ip, login_at)
       SELECT $1, $2, false, 'INVALID_2FA_CODE', '10.78.0.' || n, now() - interval '2 hours' - interval '1 second' * n FROM generate_series(1, 20) n`,
      [ctx.user.id, ctx.user.login],
    );
    await sql(`UPDATE user_two_factor SET last_used_step = NULL, sessions_ended_at = now() - interval '4 hours' WHERE user_id = $1`, [ctx.user.id]);
    const id = expectStatus(await signIn(ctx.user.login), 200, 'login').data.challengeId;
    const res = expectStatus(await verify(id, codeOf(ctx.app.key)), 429, 'a right app code');
    expect(res.error.code === 'TWO_FACTOR_LOCKED', 'code', res.error);
    expectStatus(await verify(id, ctx.app.codes[1]), 200, 'recovery code');
  }],
  ['changing the app, new recovery codes and disconnecting need the password and a code', async () => {
    const token = (await verify((await signIn(ctx.user.login)).data.challengeId, ctx.app.codes[2])).data.accessToken;
    const start = (body) => call('/auth/two-factor/start', { body, token });
    expect(expectStatus(await start({ password: PASSWORD }), 400, 'no code').error.code === 'TWO_FACTOR_CODE_NEEDED', 'code needed');
    expectStatus(await start({ password: PASSWORD, code: wrongOf(ctx.app.key) }), 403, 'wrong code');
    expectStatus(await call('/auth/two-factor/disable', { body: { password: PASSWORD, code: wrongOf(ctx.app.key) }, token }), 403, 'disable');
    const renewed = expectStatus(await call('/auth/two-factor/recovery-codes', { body: { password: PASSWORD, code: ctx.app.codes[3] }, token }), 200, 'new codes').data.recoveryCodes;
    expectStatus(await call('/auth/two-factor/disable', { body: { password: PASSWORD, code: ctx.app.codes[4] }, token }), 403, 'old recovery code');
    ctx.app.codes = renewed;
    const setup = expectStatus(await start({ password: PASSWORD, code: renewed[0] }), 200, 'another app').data;
    expectStatus(await verify((await signIn(ctx.user.login)).data.challengeId, renewed[1]), 200, 'the old app stays until the new one is confirmed');
    const done = expectStatus(await call('/auth/two-factor/enable', { body: { code: codeOf(setup.key) }, token }), 200, 'enable another').data;
    ctx.app = { key: setup.key, codes: done.recoveryCodes, token: done.session.accessToken };
    expectStatus(await call('/auth/two-factor/disable', { body: { password: PASSWORD, code: ctx.app.codes[0] }, token: ctx.app.token }), 200, 'disable');
    expect((await signIn(ctx.user.login)).data.accessToken, 'one step again');
  }],
  ['a mandatory role closes everything but the set-up, for open sessions too', async () => {
    const role = expectStatus(await ctx.sa.post('/roles', { name: `Tfa ${uid()}`, permissions: ['PAYMENTS_VIEW', 'STAFF_VIEW'] }), 201, 'role').data;
    ctx.cleanup.push(() => ctx.sa.delete(`/roles/${role.id}`));
    ctx.member = await staff({ roleId: role.id });
    const open = expectStatus(await signIn(ctx.member.login), 200, 'login');
    const api = client(open.data.accessToken);
    expectStatus(await api.get('/users'), 200, 'works before the rule');
    await setPolicy([], [role.id]);
    for (const path of ['/users', '/profile', '/settings']) {
      expect(expectStatus(await api.get(path), 403, path).error.code === 'TWO_FACTOR_SETUP_REQUIRED', path);
    }
    const refreshed = expectStatus(await call('/auth/refresh', { cookie: open.cookie }), 200, 'refresh');
    expectStatus(await client(refreshed.data.accessToken).get('/users'), 403, 'a refreshed token does not help');
    expect(refreshed.data.user.mustSetupTwoFactor === true, 'flag for the page');
    const fresh = expectStatus(await signIn(ctx.member.login), 200, 'login').data;
    expectStatus(await client(fresh.accessToken).get('/users'), 403, 'nor does a new login');
    ctx.memberApp = await connect(ctx.member);
    expectStatus(await client(ctx.memberApp.token).get('/users'), 200, 'open after the set-up');
    const off = expectStatus(await call('/auth/two-factor/disable', { body: { password: PASSWORD, code: ctx.memberApp.codes[0] }, token: ctx.memberApp.token }), 403, 'cannot be switched off');
    expect(off.error.code === 'TWO_FACTOR_MANDATORY', 'code', off.error);
  }],
  ['only a super admin sets the rule and resets, never for himself', async () => {
    const api = client(ctx.memberApp.token);
    expectStatus(await api.get('/two-factor/policy'), 403, 'policy');
    expectStatus(await api.put('/two-factor/policy', { accountTypes: [], roleIds: [] }), 403, 'set policy');
    expectStatus(await api.post(`/users/${ctx.user.id}/two-factor/reset`), 403, 'reset');
    const list = expectStatus(await api.get(`/users?search=${ctx.member.login}`), 200, 'list').data;
    expect(!('twoFactorEnabled' in list[0]), 'staff do not see who has no second step', list[0]);
    const me = expectStatus(await ctx.sa.get('/auth/me'), 200, 'me').data;
    expectStatus(await ctx.sa.post(`/users/${me.id}/two-factor/reset`), 403, 'own reset');
    expectStatus(await ctx.sa.put('/two-factor/policy', { accountTypes: ['KIOSK'], roleIds: [] }), 400, 'the kiosk cannot be made to use it');
  }],
  ['reset for a lost phone ends the sessions and the open sockets at once', async () => {
    const socket = io(new URL('/realtime', API).href, { auth: { token: ctx.memberApp.token }, transports: ['websocket'], reconnection: false });
    await new Promise((resolve, reject) => socket.on('connect', resolve).on('connect_error', reject));
    await new Promise((r) => setTimeout(r, 300));
    const closed = new Promise((resolve) => socket.on('disconnect', () => resolve(true)));
    const pending = (await signIn(ctx.member.login)).data.challengeId;
    expectOk(await ctx.sa.post(`/users/${ctx.member.id}/two-factor/reset`), 'reset');
    expect(await Promise.race([closed, new Promise((r) => setTimeout(() => r(false), 3000))]), 'socket is closed');
    expectStatus(await client(ctx.memberApp.token).get('/auth/me'), 401, 'access token');
    expectStatus(await call('/auth/refresh', { cookie: ctx.memberApp.cookie }), 401, 'refresh token');
    expectStatus(await verify(pending, codeOf(ctx.memberApp.key, 1)), 401, 'a login under way');
    const next = expectStatus(await signIn(ctx.member.login), 200, 'login').data;
    expect(next.accessToken && next.user.mustSetupTwoFactor, 'password, then the set-up again', next);
    expectStatus(await ctx.sa.post(`/users/${ctx.member.id}/two-factor/reset`), 409, 'nothing left to reset');
  }],
  ['the kiosk is never asked, whatever the rule', async () => {
    await setPolicy(['STAFF', 'DOCTOR']);
    const kiosk = await asUser('panel01');
    expectStatus(await kiosk.get('/kiosk/catalog'), 200, 'kiosk works');
    expectStatus(await kiosk.post('/auth/two-factor/start', { password: 'panel01' }), 403, 'and cannot connect an app');
    const doctor = expectStatus(await call('/auth/login', { body: { login: 'doctor01', password: 'doctor01' } }), 200, 'doctor').data;
    expect(doctor.user.mustSetupTwoFactor === true, 'a doctor is asked');
    const policy = await setPolicy([]);
    expect(!policy.accountTypes.length && !policy.roleIds.length, 'off again', policy);
    expectStatus(await client(doctor.accessToken).get('/profile'), 200, 'and everything opens again');
  }],
  ['a password reset stops a login that waits for its code', async () => {
    const user = await staff();
    const app = await connect(user);
    const id = (await signIn(user.login)).data.challengeId;
    expectOk(await ctx.sa.post(`/users/${user.id}/reset-password`, { newPassword: 'Other-Pass-2026' }), 'reset password');
    expectStatus(await verify(id, app.codes[0]), 401, 'code after the reset');
    const next = expectStatus(await call('/auth/login', { body: { login: user.login, password: 'Other-Pass-2026' } }), 200, 'new password').data;
    expect(next.twoFactorRequired, 'the app is still asked for');
  }],
];

ctx.sa = await superAdmin();
await runScenarios('Two-factor sign-in', scenarios, ctx);
await setPolicy([]).catch(() => undefined);
for (const undo of ctx.cleanup.reverse()) await undo().catch(() => undefined);
