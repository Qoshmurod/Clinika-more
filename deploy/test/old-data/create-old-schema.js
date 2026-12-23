// Builds the schema of the old application: the migrations it had, and nothing newer. Run in backend/ after `npm run build`.
const { join } = require('path');
const dist = join(process.cwd(), 'dist', 'database');
const { AppDataSource } = require(join(dist, 'data-source.js'));
const { DataSource } = require(require.resolve('typeorm', { paths: [process.cwd()] }));

const LAST_OLD_MIGRATION = 1793002300000; // MeasureScale3

(async () => {
  const all = await new DataSource(AppDataSource.options).initialize();
  const old = all.migrations.filter((m) => Number(m.constructor.name.slice(-13)) <= LAST_OLD_MIGRATION).map((m) => m.constructor);
  await all.destroy();
  const ds = await new DataSource({ ...AppDataSource.options, migrations: old, logging: false }).initialize();
  const ran = await ds.runMigrations({ transaction: 'all' });
  // The old server also has this journal row; the file of that migration no longer exists
  await ds.query(`INSERT INTO typeorm_migrations (timestamp, name) VALUES (1793001000000, 'PaymentValidUntil1793001000000')`);
  await ds.destroy();
  if (ran.length !== 17) throw new Error(`expected 17 old migrations, got ${ran.length}`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
