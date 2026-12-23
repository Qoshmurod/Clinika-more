/**
 * Upgrades a restored copy of the old application's database and proves that nothing was lost.
 * Run by deploy/move-old-data.sh; see docs/moving-old-data.md. It works on the database in DATABASE_NAME and refuses any
 * database that the script did not create (name and marker). The report has totals and receipt numbers, no patient data.
 */
import { randomInt } from 'crypto';
import { DataSource } from 'typeorm';
import { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { isPermissionCode } from '../../common/permissions/permissions.catalog';
import { buildConfig } from '../../config/configuration';
import { loadEnvFiles } from '../../config/load-env';
import { SETTING_KEYS } from '../../modules/settings/settings.types';
import { SITE_CONTENT_SETTING_KEY } from '../../modules/website/domain/site-content';
import { WEBSITE_SETTINGS_KEY } from '../../modules/website/domain/site-settings';
import { buildTypeOrmOptions } from '../typeorm.options';
import { compareSchemas, compareSnapshots, RENAMED_PERMISSIONS, RETIRED_MIGRATIONS, unknownMigrations } from './compare';
import { describeSchema, takeSnapshot } from './snapshot';

const TARGET_NAME = /^move_[a-z0-9_]{1,40}$/;
const MARKER = 'clinika-move-target';
const MARKER_VERIFIED = 'clinika-move-verified';

const print = (line = ''): void => console.log(line);

class MoveError extends Error {
  constructor(
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
  }
}

/** Works on all branches, like AppDataSource: after the migrations row-level security applies to an ordinary database owner. */
const connect = async (database: string): Promise<DataSource> => {
  const options = buildTypeOrmOptions(buildConfig()) as PostgresConnectionOptions;
  const extra = { ...options.extra, options: `${(options.extra as { options: string }).options} -c app.scope=all -c app.head_office=1` };
  return new DataSource({ ...options, database, logging: false, extra }).initialize();
};

const migrationNames = (ds: DataSource): string[] => ds.migrations.map((m) => m.name ?? m.constructor.name);

const assertTarget = async (ds: DataSource): Promise<void> => {
  const [{ name, marker }] = await ds.query(
    `SELECT d.datname AS name, shobj_description(d.oid, 'pg_database') AS marker FROM pg_database d WHERE d.datname = current_database()`,
  );
  if (!TARGET_NAME.test(name) || (marker !== MARKER && marker !== MARKER_VERIFIED)) {
    throw new MoveError(`"${name}" was not created by deploy/move-old-data.sh; nothing was changed`);
  }
};

const appliedMigrations = async (ds: DataSource): Promise<string[]> => {
  const [{ found }] = await ds.query(`SELECT to_regclass('public.typeorm_migrations') IS NOT NULL AS found`);
  const rows: { name: string }[] = found ? await ds.query(`SELECT name FROM typeorm_migrations ORDER BY timestamp, id`) : [];
  if (!rows.length) throw new MoveError('the dump has no migration journal, so it is not a database of the old application');
  return rows.map((r) => r.name);
};

/** Schema of an empty database built by the same migrations, in a temporary database next to the target. */
const freshSchema = async (ds: DataSource, target: string): Promise<string[]> => {
  const name = `${target}_ref`;
  await ds.query(`DROP DATABASE IF EXISTS "${name}"`);
  await ds.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  try {
    const ref = await connect(name);
    try {
      await ref.runMigrations({ transaction: 'all' });
      return await describeSchema(ref);
    } finally {
      await ref.destroy();
    }
  } finally {
    await ds.query(`DROP DATABASE IF EXISTS "${name}"`);
  }
};

const printSampleReceipts = async (ds: DataSource): Promise<void> => {
  const ids: { id: string }[] = await ds.query(`SELECT id FROM payments WHERE deleted_at IS NULL ORDER BY id`);
  const picked = new Set<string>();
  while (picked.size < Math.min(10, ids.length)) picked.add(ids[randomInt(ids.length)].id);
  if (!picked.size) return;
  const rows: { line: string }[] = await ds.query(
    `SELECT format('%s  %s  %s  %s  %s', receipt_number, to_char(created_at, 'YYYY-MM-DD HH24:MI'), total_amount, method, status) AS line
     FROM payments WHERE id = ANY ($1) ORDER BY created_at`,
    [[...picked]],
  );
  print('\nCompare these receipts by eye in the old and the new application:');
  rows.forEach((r) => print(`  ${r.line}`));
};

/** The same right under its new code: whoever had it in the old application keeps it. The old rows stay, unused. */
const carryRenamedPermissions = async (ds: DataSource): Promise<void> => {
  for (const [oldCode, newCode] of Object.entries(RENAMED_PERMISSIONS)) {
    const [{ roles, users }] = await ds.query(
      `WITH r AS (INSERT INTO role_permissions (role_id, permission, can_grant)
           SELECT role_id, $2, can_grant FROM role_permissions WHERE permission = $1 ON CONFLICT DO NOTHING RETURNING 1),
         u AS (INSERT INTO user_permissions (user_id, permission, can_grant, granted_by_id)
           SELECT user_id, $2, can_grant, granted_by_id FROM user_permissions WHERE permission = $1 ON CONFLICT DO NOTHING RETURNING 1)
       SELECT (SELECT count(*) FROM r) AS roles, (SELECT count(*) FROM u) AS users`,
      [oldCode, newCode],
    );
    print(`Permission ${oldCode} is now ${newCode}: given to ${roles} roles and ${users} accounts that had it`);
  }
};

/** Codes and settings the new application ignores. They stay in the database but have no effect. */
const unusedValues = async (ds: DataSource): Promise<string[]> => {
  const codes: { code: string }[] = await ds.query(`SELECT permission AS code FROM role_permissions UNION SELECT permission FROM user_permissions ORDER BY 1`);
  const settings: { key: string }[] = await ds.query(`SELECT key FROM system_settings ORDER BY 1`);
  const known: string[] = [...SETTING_KEYS, SITE_CONTENT_SETTING_KEY, WEBSITE_SETTINGS_KEY];
  return [
    ...codes.filter((c) => !isPermissionCode(c.code) && !(c.code in RENAMED_PERMISSIONS)).map((c) => `permission ${c.code}`),
    ...settings.filter((s) => !known.includes(s.key)).map((s) => `setting ${s.key}`),
  ];
};

const main = async (): Promise<void> => {
  loadEnvFiles();
  const target = buildConfig().database.name;
  if (!TARGET_NAME.test(target)) throw new MoveError(`DATABASE_NAME is "${target}", expected move_...; nothing was changed`);
  const ds = await connect(target);
  try {
    await assertTarget(ds);
    // A new attempt has to earn the verified mark again
    await ds.query(`COMMENT ON DATABASE "${target}" IS '${MARKER}'`);

    const applied = await appliedMigrations(ds);
    const inCode = migrationNames(ds);
    const unknown = unknownMigrations(applied, inCode);
    if (unknown.length) throw new MoveError('the old database has migrations this version does not know; nothing was changed', unknown);
    applied.filter((name) => name in RETIRED_MIGRATIONS).forEach((name) => print(`Known old migration ${name}: ${RETIRED_MIGRATIONS[name]}`));

    const before = await takeSnapshot(ds);
    print(`Old database: ${Object.keys(before.tables).length} tables, ${applied.length} migrations applied`);
    const ran = await ds.runMigrations({ transaction: 'all' });
    print(`Migrations run now: ${ran.length}`);
    await carryRenamedPermissions(ds);
    const after = await takeSnapshot(ds, before);

    const problems = compareSnapshots(before, after);
    const { missing, extra } = compareSchemas(await describeSchema(ds), await freshSchema(ds, target));
    problems.push(...missing.map((line) => `schema: missing ${line}`));

    print('\nRows per table (old tables):');
    for (const [table, t] of Object.entries(before.tables)) print(`  ${table}: ${t.rows} -> ${after.tables[table]?.rows ?? 'gone'}`);
    print('\nTotals (compare with the reports of the old application):');
    for (const [key, value] of Object.entries(after.figures)) print(`  ${key}: ${value}`);
    await printSampleReceipts(ds);

    const unused = [...extra, ...(await unusedValues(ds))];
    if (unused.length) {
      print('\nKept in the database but not used by the new application (review by hand):');
      unused.forEach((line) => print(`  ${line}`));
    }

    if (problems.length) throw new MoveError('the check found differences, do not use this database', problems);
    await ds.query(`COMMENT ON DATABASE "${target}" IS '${MARKER_VERIFIED}'`);
    print(`\nRESULT: OK. Every old row and column in "${target}" is unchanged.`);
  } finally {
    await ds.destroy();
  }
};

main().catch((e: unknown) => {
  // Database errors may quote row values (detail), so only the message is printed
  print(`\nRESULT: FAILED. ${e instanceof Error ? e.message : 'unknown error'}`);
  if (e instanceof MoveError) e.details.forEach((line) => print(`  ${line}`));
  process.exitCode = 1;
});
