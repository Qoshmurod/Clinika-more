// Helpers for API smoke scripts. They run against a live backend with the demo seed:
//   node test/smoke/<name>.smoke.mjs        (API_BASE overrides http://localhost:4000/api/v1)
import { readFileSync } from 'node:fs';

export const API = process.env.API_BASE ?? 'http://localhost:4000/api/v1';

export async function request(method, path, { token, body, raw = false } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  return toResult(res, raw);
}

/** multipart/form-data request (`form` is a FormData, see fixtures.mjs `formData`). */
export async function requestForm(method, path, { token, form }) {
  const res = await fetch(`${API}${path}`, { method, headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
  return toResult(res, false);
}

async function toResult(res, raw) {
  if (raw) return { status: res.status, headers: res.headers, buffer: Buffer.from(await res.arrayBuffer()) };
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, body: json, data: json?.data, error: json?.error, meta: json?.meta };
}

const tokens = new Map();
const LOGIN_RETRIES = 3;
const DEFAULT_RETRY_SECONDS = 65;

/** POST /auth/login → `{ accessToken, user, … }` (the refresh token comes as the httpOnly cookie). On 429 (LOGIN_THROTTLE_LIMIT) waits Retry-After / 65 s, 3 times. */
export async function loginSession(name, password = name) {
  for (let attempt = 0; ; attempt++) {
    const res = await request('POST', '/auth/login', { body: { login: name, password } });
    if (res.status === 429 && attempt < LOGIN_RETRIES) {
      const retryAfter = Number(res.headers.get('retry-after'));
      const wait = retryAfter > 0 ? retryAfter + 1 : DEFAULT_RETRY_SECONDS;
      console.log(`  … login ${name} throttled, retrying in ${wait}s`);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    if (res.status !== 200 && res.status !== 201) throw new Error(`login ${name} failed: ${res.status} ${JSON.stringify(res.body)}`);
    return res.data;
  }
}

/**
 * Access token for a login, cached per login + password: the API re-reads permissions on every request,
 * so a cached token sees grant changes, and fewer logins keep the smoke runs under the login throttle.
 */
export async function login(name, password = name) {
  const key = `${name}\u0000${password}`;
  if (!tokens.has(key)) tokens.set(key, (await loginSession(name, password)).accessToken);
  return tokens.get(key);
}

export function client(token) {
  return {
    token,
    get: (path) => request('GET', path, { token }),
    post: (path, body = {}) => request('POST', path, { token, body }),
    patch: (path, body = {}) => request('PATCH', path, { token, body }),
    put: (path, body = {}) => request('PUT', path, { token, body }),
    delete: (path, body) => request('DELETE', path, { token, body }),
    raw: (path) => request('GET', path, { token, raw: true }),
    rawPost: (path, body = {}) => request('POST', path, { token, body, raw: true }),
    upload: (path, form, method = 'POST') => requestForm(method, path, { token, form }),
  };
}

export const asUser = async (name, password = name) => client(await login(name, password));
/** Demo seed accounts (SEED_DEMO_DATA=true). */
export const superAdmin = () => asUser('admin01');
export const manager = () => asUser('manager01');
export const registrar = () => asUser('registrar01');

export function expect(condition, message, extra) {
  if (!condition) throw new Error(extra === undefined ? message : `${message} — ${JSON.stringify(extra)}`);
}

export function expectStatus(res, status, label) {
  expect(res.status === status, `${label}: expected HTTP ${status}, got ${res.status}`, res.body);
  return res;
}

export function expectOk(res, label) {
  expect(res.status === 200 || res.status === 201, `${label}: expected HTTP 200/201, got ${res.status}`, res.body);
  return res;
}

export const uid = () => Math.random().toString(36).slice(2, 8);

export async function createPatient(api) {
  const phone = `+99890${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const res = await api.post('/patients', {
    firstName: 'O‘tkir',
    lastName: `Smoke${uid()}`,
    middleName: 'Smokovich',
    phone,
    birthDate: '1990-05-01',
    address: 'Toshkent sh., Chilonzor tumani',
    passport: 'AB1234567',
  });
  expectStatus(res, 201, 'create patient');
  return res.data;
}

/** All active catalogue services (departments flattened). */
export async function allServices(api) {
  const catalog = expectStatus(await api.get('/kiosk/catalog'), 200, 'catalog').data;
  return catalog.departments.flatMap((d) => d.services);
}

/** `count` services from different departments, each with its own available doctor who provides it. */
export async function pickServices(api, count) {
  const catalog = expectStatus(await api.get('/kiosk/catalog'), 200, 'catalog').data;
  const doctors = expectStatus(await api.get('/doctors?available=true&limit=100'), 200, 'doctors').data;
  const picks = [];
  for (const department of catalog.departments) {
    for (const service of department.services) {
      // distinct departments and distinct doctors → one ticket per pick
      const doctor = doctors.find(
        (d) => d.isAvailable && d.services?.some((s) => s.id === service.id) && !picks.some((p) => p.doctor.id === d.id),
      );
      if (doctor && !picks.some((p) => p.department === department.id)) picks.push({ service, doctor, department: department.id });
    }
  }
  expect(picks.length >= count, `need ${count} services in different departments with an available doctor`, picks.length);
  return picks.slice(0, count);
}

/** Runs scenarios in order and stops at the first failure (later scenarios depend on earlier state). */
export async function runScenarios(title, scenarios, ctx) {
  console.log(`\n${title}`);
  for (const [name, fn] of scenarios) {
    try {
      await fn(ctx);
      console.log(`  ✓ ${name}`);
    } catch (error) {
      console.log(`  ✗ ${name}\n      ${error.message}`);
      console.log('\nFAILED');
      process.exitCode = 1;
      return;
    }
  }
  console.log(`\nOK (${scenarios.length} scenarios)`);
}

/** `KEY=value` lines of the repo-root .env (the backend reads it too); missing file → {}. */
const rootEnv = () => {
  try {
    const text = readFileSync(new URL('../../../.env', import.meta.url), 'utf8');
    return Object.fromEntries(text.split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
  } catch {
    return {};
  }
};

/**
 * Direct SQL for set-ups the API cannot make (e.g. a payment dated on an earlier day). Connects like the backend:
 * DATABASE_HOST / _PORT / _NAME / _USER / _PASSWORD from the environment, else from the repo-root .env.
 */
export async function sql(text, params = []) {
  const { default: pg } = await import('pg');
  const env = { ...rootEnv(), ...process.env };
  const db = new pg.Client({
    host: env.DATABASE_HOST,
    port: Number(env.DATABASE_PORT ?? 5432),
    database: env.DATABASE_NAME,
    user: env.DATABASE_USER,
    password: env.DATABASE_PASSWORD,
  });
  await db.connect();
  // All branches: a database owner that is not a superuser is under row-level security too
  await db.query("SELECT set_config('app.scope', 'all', false), set_config('app.head_office', '1', false)");
  try {
    return (await db.query(text, params)).rows;
  } finally {
    await db.end();
  }
}

