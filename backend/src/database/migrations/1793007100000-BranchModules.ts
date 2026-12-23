import { MigrationInterface, QueryRunner } from 'typeorm';
import { APP_DB_ROLE, MODULE_BRANCH_TABLES } from '../reference/branch-tables';

const SCOPE_ALL = `(SELECT current_setting('app.scope', true)) = 'all'`;
const SCOPE_BRANCH = `(SELECT nullif(current_setting('app.branch_id', true), '')::uuid)`;

/**
 * Appointments, medical notes, online payments, SMS, laboratory journals and hygiene training belong to a branch, like the
 * tables protected by the Branches migration. Runs after both, whichever of them the database received first: rows that
 * already exist come from a single clinic and go to the main branch.
 */
export class BranchModules1793007100000 implements MigrationInterface {
  name = 'BranchModules1793007100000';

  public async up(q: QueryRunner): Promise<void> {
    const [{ id: mainId }] = (await q.query('SELECT id FROM branches WHERE is_main')) as { id: string }[];
    for (const { table, parents } of MODULE_BRANCH_TABLES) {
      // A constant default fills existing rows without rewriting the table or firing its triggers (signed notes stay untouched)
      await q.query(`ALTER TABLE "${table}" ADD COLUMN "branch_id" uuid NOT NULL DEFAULT '${mainId}'`);
      await q.query(`ALTER TABLE "${table}" ALTER COLUMN "branch_id" SET DEFAULT app_default_branch()`);
      await q.query(`ALTER TABLE "${table}" ADD CONSTRAINT "fk_${table}_branch" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT`);
      await q.query(`CREATE INDEX "idx_${table}_branch" ON "${table}" ("branch_id")`);
      const args = parents.flat().map((a) => `'${a}'`).join(', ');
      const columns = ['branch_id', ...parents.map(([column]) => column)].map((c) => `"${c}"`).join(', ');
      await q.query(
        `CREATE TRIGGER "trg_${table}_branch" BEFORE INSERT OR UPDATE OF ${columns} ON "${table}" FOR EACH ROW EXECUTE FUNCTION branch_guard(${args})`,
      );
      await q.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
      await q.query(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
      await q.query(`CREATE POLICY "branch_scope" ON "${table}" USING (${SCOPE_ALL} OR branch_id = ${SCOPE_BRANCH})`);
    }
    await q.query('DROP INDEX "uq_lab_assays_name"');
    await q.query('CREATE UNIQUE INDEX "uq_lab_assays_name" ON "lab_assays" ("branch_id", lower("name"))');
    await this.grant(q);
  }

  /** Default privileges cover only tables created by the user that set them. */
  private async grant(q: QueryRunner): Promise<void> {
    const [{ found }] = (await q.query('SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS found', [APP_DB_ROLE])) as { found: boolean }[];
    if (!found) return;
    await q.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${APP_DB_ROLE}`);
    await q.query(`GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ${APP_DB_ROLE}`);
    await q.query(`REVOKE INSERT, UPDATE, DELETE ON "typeorm_migrations", "geo_regions", "geo_units" FROM ${APP_DB_ROLE}`);
  }

  /** Only while there is one branch, as in the Branches migration. */
  public async down(q: QueryRunner): Promise<void> {
    const [{ n }] = (await q.query('SELECT count(*)::int AS n FROM branches')) as { n: number }[];
    if (n > 1) throw new Error('Cannot revert BranchModules: there is more than one branch');
    await q.query('DROP INDEX "uq_lab_assays_name"');
    for (const { table } of [...MODULE_BRANCH_TABLES].reverse()) {
      await q.query(`DROP TRIGGER "trg_${table}_branch" ON "${table}"`);
      await q.query(`DROP POLICY "branch_scope" ON "${table}"`);
      await q.query(`ALTER TABLE "${table}" NO FORCE ROW LEVEL SECURITY`);
      await q.query(`ALTER TABLE "${table}" DISABLE ROW LEVEL SECURITY`);
      await q.query(`ALTER TABLE "${table}" DROP COLUMN "branch_id"`);
    }
    await q.query('CREATE UNIQUE INDEX "uq_lab_assays_name" ON "lab_assays" (lower("name"))');
  }
}
