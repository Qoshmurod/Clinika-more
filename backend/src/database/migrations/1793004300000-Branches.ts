import { MigrationInterface, QueryRunner } from 'typeorm';
import { APP_DB_ROLE, BRANCH_JOURNALS, FIRST_BRANCH_TABLES } from '../reference/branch-tables';
import { UZ_REGIONS } from '../reference/uz-regions';

/** Holders of these codes edit data shared by every branch, so they stay in the head office (they see everything today). */
const NETWORK_CODES = ['SERVICES_MANAGE', 'LAB_TESTS_MANAGE', 'WEBSITE_MANAGE', 'WEBSITE_SETTINGS', 'PAYMENT_VALIDITY_SET', 'SYSTEM_UPDATE'];

const SCOPE_ALL = `(SELECT current_setting('app.scope', true)) = 'all'`;
const SCOPE_BRANCH = `(SELECT nullif(current_setting('app.branch_id', true), '')::uuid)`;
const HEAD_OFFICE = `(SELECT current_setting('app.head_office', true)) = '1'`;

/**
 * One clinic → a network of branches.
 *
 * - `branches` with the main branch, to which all existing data is assigned;
 * - `branch_id` on every branch table, filled by default from the request scope (`app.branch_id`);
 * - row-level security: a session sees and writes only the branch in its scope. No scope → no rows (fail closed);
 * - `branch_guard`: a row can never point to a patient, doctor, payment … of another branch;
 * - regions, districts and cities of Uzbekistan for branch and patient addresses.
 */
export class Branches1793004300000 implements MigrationInterface {
  name = 'Branches1793004300000';

  public async up(q: QueryRunner): Promise<void> {
    await this.createGeo(q);
    const mainId = await this.createBranches(q);
    await this.createFunctions(q);
    await this.addUserBranch(q, mainId);

    for (const { table, parents } of FIRST_BRANCH_TABLES) {
      // A constant default fills existing rows without rewriting the table
      await q.query(`ALTER TABLE "${table}" ADD COLUMN "branch_id" uuid NOT NULL DEFAULT '${mainId}'`);
      await q.query(`ALTER TABLE "${table}" ALTER COLUMN "branch_id" SET DEFAULT app_default_branch()`);
      await this.addBranchKey(q, table);
      const args = parents.flat().map((a) => `'${a}'`).join(', ');
      const columns = ['branch_id', ...parents.map(([column]) => column)].map((c) => `"${c}"`).join(', ');
      await q.query(
        `CREATE TRIGGER "trg_${table}_branch" BEFORE INSERT OR UPDATE OF ${columns} ON "${table}" FOR EACH ROW EXECUTE FUNCTION branch_guard(${args})`,
      );
      await this.protect(q, table);
    }
    for (const table of BRANCH_JOURNALS) {
      await q.query(`ALTER TABLE "${table}" ADD COLUMN "branch_id" uuid DEFAULT '${mainId}'`);
      await q.query(`ALTER TABLE "${table}" ALTER COLUMN "branch_id" SET DEFAULT app_default_branch()`);
      await this.addBranchKey(q, table);
      await q.query(`CREATE TRIGGER "trg_${table}_branch" BEFORE INSERT ON "${table}" FOR EACH ROW EXECUTE FUNCTION branch_from_actor()`);
      await this.protect(q, table);
    }

    await this.rekeyPerBranch(q);
    await this.createAppRole(q);
  }

  private async createGeo(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "geo_regions" (
      "id" smallint PRIMARY KEY, "kind" varchar(16) NOT NULL,
      "name_uz" varchar(100) NOT NULL, "name_uz_cyrl" varchar(100) NOT NULL, "name_ru" varchar(100) NOT NULL,
      CONSTRAINT "chk_geo_regions_kind" CHECK (kind IN ('REPUBLIC', 'REGION', 'CAPITAL')))`);
    await q.query(`CREATE TABLE "geo_units" (
      "id" integer PRIMARY KEY, "region_id" smallint NOT NULL REFERENCES "geo_regions"("id") ON DELETE RESTRICT, "kind" varchar(16) NOT NULL,
      "name_uz" varchar(100) NOT NULL, "name_uz_cyrl" varchar(100) NOT NULL, "name_ru" varchar(100) NOT NULL,
      "is_active" boolean NOT NULL DEFAULT true,
      CONSTRAINT "chk_geo_units_kind" CHECK (kind IN ('DISTRICT', 'CITY')),
      CONSTRAINT "uq_geo_units_region_id" UNIQUE ("region_id", "id"),
      CONSTRAINT "uq_geo_units_region_name" UNIQUE ("region_id", "name_uz"))`);
    for (const r of UZ_REGIONS) {
      await q.query('INSERT INTO geo_regions (id, kind, name_uz, name_uz_cyrl, name_ru) VALUES ($1, $2, $3, $4, $5)', [r.id, r.kind, r.uz, r.cyrl, r.ru]);
      await q.query(
        `INSERT INTO geo_units (id, region_id, kind, name_uz, name_uz_cyrl, name_ru)
         SELECT u.id, $1, u.kind, u.uz, u.cyrl, u.ru FROM unnest($2::int[], $3::text[], $4::text[], $5::text[], $6::text[]) AS u(id, kind, uz, cyrl, ru)`,
        [r.id, ...[0, 1, 2, 3, 4].map((i) => r.units.map((unit) => unit[i]))],
      );
    }
    await q.query('ALTER TABLE "patients" ADD COLUMN "region_id" smallint REFERENCES "geo_regions"("id") ON DELETE RESTRICT, ADD COLUMN "district_id" integer');
    await this.addDistrictKey(q, 'patients');
  }

  /** The district must be one of the chosen region. */
  private async addDistrictKey(q: QueryRunner, table: string): Promise<void> {
    await q.query(`ALTER TABLE "${table}"
      ADD CONSTRAINT "fk_${table}_district" FOREIGN KEY ("region_id", "district_id") REFERENCES "geo_units"("region_id", "id") ON DELETE RESTRICT,
      ADD CONSTRAINT "chk_${table}_district_region" CHECK (district_id IS NULL OR region_id IS NOT NULL)`);
    await q.query(`CREATE INDEX "idx_${table}_district" ON "${table}" ("region_id", "district_id")`);
  }

  private async createBranches(q: QueryRunner): Promise<string> {
    await q.query(`CREATE TABLE "branches" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "code" varchar(20) NOT NULL, "name" varchar(150) NOT NULL,
      "region_id" smallint REFERENCES "geo_regions"("id") ON DELETE RESTRICT, "district_id" integer,
      "address" varchar(500), "phone" varchar(32),
      "is_main" boolean NOT NULL DEFAULT false, "is_active" boolean NOT NULL DEFAULT true,
      "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "chk_branches_code" CHECK (code ~ '^[A-Z0-9][A-Z0-9-]*$'),
      CONSTRAINT "chk_branches_main_active" CHECK (is_active OR NOT is_main))`);
    await q.query('CREATE UNIQUE INDEX "uq_branches_code" ON "branches" ("code")');
    await q.query('CREATE UNIQUE INDEX "uq_branches_name" ON "branches" (lower("name"))');
    await q.query('CREATE UNIQUE INDEX "uq_branches_main" ON "branches" ("is_main") WHERE is_main');
    await this.addDistrictKey(q, 'branches');
    const [{ id }] = (await q.query(`INSERT INTO branches (code, name, is_main) VALUES ('MAIN', 'Asosiy filial', true) RETURNING id`)) as { id: string }[];
    return id;
  }

  private async createFunctions(q: QueryRunner): Promise<void> {
    // The branch in scope; without one, the only open branch (a single clinic never has to choose).
    await q.query(`CREATE FUNCTION app_default_branch() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
      SELECT coalesce(
        nullif(current_setting('app.branch_id', true), '')::uuid,
        (SELECT (array_agg(id))[1] FROM (SELECT id FROM branches WHERE is_active LIMIT 2) b HAVING count(*) = 1))
    $$`);
    // SECURITY DEFINER + scope "all" for the lookup: the parent is found even when it is in another branch, so the
    // mismatch is refused. set_config instead of a SET clause, which only a superuser may write for a custom setting.
    await q.query(`CREATE FUNCTION branch_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
      DECLARE
        i int := 0;
        ref uuid;
        parent uuid;
        scope text := coalesce(current_setting('app.scope', true), '');
      BEGIN
        IF TG_OP = 'UPDATE' AND NEW.branch_id IS DISTINCT FROM OLD.branch_id THEN
          RAISE EXCEPTION 'A row of % cannot move to another branch', TG_TABLE_NAME USING ERRCODE = 'BR003';
        END IF;
        PERFORM set_config('app.scope', 'all', true);
        WHILE i < TG_NARGS LOOP
          EXECUTE format('SELECT ($1).%I', TG_ARGV[i]) INTO ref USING NEW;
          IF ref IS NOT NULL THEN
            EXECUTE format('SELECT branch_id FROM %I WHERE id = $1', TG_ARGV[i + 1]) INTO parent USING ref;
            IF parent IS NOT NULL THEN
              IF NEW.branch_id IS NULL THEN
                NEW.branch_id := parent;
              ELSIF NEW.branch_id <> parent THEN
                RAISE EXCEPTION '%.% points to another branch', TG_TABLE_NAME, TG_ARGV[i] USING ERRCODE = 'BR002';
              END IF;
            END IF;
          END IF;
          i := i + 2;
        END LOOP;
        PERFORM set_config('app.scope', scope, true);
        IF NEW.branch_id IS NULL THEN
          RAISE EXCEPTION 'A branch must be chosen to add a row to %', TG_TABLE_NAME USING ERRCODE = 'BR001';
        END IF;
        RETURN NEW;
      END
    $$`);
    await q.query(`CREATE FUNCTION branch_from_actor() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
      DECLARE
        scope text := coalesce(current_setting('app.scope', true), '');
      BEGIN
        IF NEW.branch_id IS NULL AND NEW.user_id IS NOT NULL THEN
          PERFORM set_config('app.scope', 'all', true);
          SELECT branch_id INTO NEW.branch_id FROM users WHERE id = NEW.user_id;
          PERFORM set_config('app.scope', scope, true);
        END IF;
        RETURN NEW;
      END
    $$`);
  }

  private async addUserBranch(q: QueryRunner, mainId: string): Promise<void> {
    await q.query('ALTER TABLE "users" ADD COLUMN "branch_id" uuid');
    await q.query(
      `UPDATE users u SET branch_id = $1
       WHERE u.role::text IN ('DOCTOR', 'KIOSK')
          OR (u.role::text = 'STAFF'
              AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = u.role_id AND rp.permission = ANY($2))
              AND NOT EXISTS (SELECT 1 FROM user_permissions up WHERE up.user_id = u.id AND up.permission = ANY($2)))
          OR (u.role::text <> 'SUPER_ADMIN' AND EXISTS (SELECT 1 FROM doctors d WHERE d.user_id = u.id))`,
      [mainId, NETWORK_CODES],
    );
    await this.addBranchKey(q, 'users');
    // NULL = head office: only super admins and staff; a doctor or a kiosk always works in one branch
    await q.query(`ALTER TABLE "users" ADD CONSTRAINT "chk_users_branch" CHECK (
      CASE role::text WHEN 'SUPER_ADMIN' THEN branch_id IS NULL WHEN 'STAFF' THEN true ELSE branch_id IS NOT NULL END)`);
    await q.query('ALTER TABLE "users" ENABLE ROW LEVEL SECURITY');
    await q.query('ALTER TABLE "users" FORCE ROW LEVEL SECURITY');
    await q.query(`CREATE POLICY "branch_scope" ON "users"
      USING (${SCOPE_ALL} OR branch_id = ${SCOPE_BRANCH} OR (branch_id IS NULL AND ${HEAD_OFFICE}))`);
    // Names of head office people stay readable (who took a payment, who closed the day); the API hides their accounts
    await q.query(`CREATE POLICY "head_office_names" ON "users" FOR SELECT
      USING (branch_id IS NULL AND (SELECT nullif(current_setting('app.scope', true), '')) IS NOT NULL)`);
  }

  private async addBranchKey(q: QueryRunner, table: string): Promise<void> {
    await q.query(`ALTER TABLE "${table}" ADD CONSTRAINT "fk_${table}_branch" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT`);
    await q.query(`CREATE INDEX "idx_${table}_branch" ON "${table}" ("branch_id")`);
  }

  private async protect(q: QueryRunner, table: string): Promise<void> {
    await q.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
    await q.query(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
    await q.query(`CREATE POLICY "branch_scope" ON "${table}" USING (${SCOPE_ALL} OR branch_id = ${SCOPE_BRANCH})`);
  }

  /** Numbers and names that were unique in the clinic are now unique in the branch. */
  private async rekeyPerBranch(q: QueryRunner): Promise<void> {
    const [{ name }] = (await q.query(
      `SELECT conname AS name FROM pg_constraint WHERE conrelid = 'queue_counters'::regclass AND contype = 'p'`,
    )) as { name: string }[];
    await q.query(`ALTER TABLE "queue_counters" DROP CONSTRAINT "${name}", ADD CONSTRAINT "${name}" PRIMARY KEY ("branch_id", "queue_date", "prefix")`);
    await q.query('DROP INDEX "uq_queue_tickets_date_number"');
    await q.query('CREATE UNIQUE INDEX "uq_queue_tickets_date_number" ON "queue_tickets" ("branch_id", "queue_date", "ticket_number")');
    await q.query('DROP INDEX "uq_day_closures_date"');
    await q.query('CREATE UNIQUE INDEX "uq_day_closures_date" ON "day_closures" ("branch_id", "date")');
    await q.query('DROP INDEX "uq_contracts_number"');
    await q.query('CREATE UNIQUE INDEX "uq_contracts_number" ON "contracts" ("branch_id", "contract_number")');
    await q.query('DROP INDEX "uq_reagents_name"');
    await q.query('CREATE UNIQUE INDEX "uq_reagents_name" ON "reagents" ("branch_id", lower("name"))');
    await q.query('ALTER TABLE "reagent_norm_stages" DROP CONSTRAINT "pk_reagent_norm_stages", ADD CONSTRAINT "pk_reagent_norm_stages" PRIMARY KEY ("branch_id", "service_id", "position")');
  }

  /**
   * A superuser ignores row-level security, and the Docker image makes POSTGRES_USER one. The API therefore switches to
   * this role on every connection. Without the right to create roles the API's own user is not a superuser either, and
   * FORCE ROW LEVEL SECURITY already covers it.
   */
  private async createAppRole(q: QueryRunner): Promise<void> {
    const [{ allowed }] = (await q.query(
      'SELECT (rolsuper OR rolcreaterole) AS allowed FROM pg_roles WHERE rolname = current_user',
    )) as { allowed: boolean }[];
    if (!allowed) return;
    await q.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_DB_ROLE}') THEN CREATE ROLE ${APP_DB_ROLE} NOLOGIN; END IF;
    END $$`);
    await q.query(`GRANT USAGE ON SCHEMA public TO ${APP_DB_ROLE}`);
    await q.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${APP_DB_ROLE}`);
    await q.query(`GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ${APP_DB_ROLE}`);
    await q.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${APP_DB_ROLE}`);
    await q.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO ${APP_DB_ROLE}`);
    await q.query(`REVOKE INSERT, UPDATE, DELETE ON "typeorm_migrations", "geo_regions", "geo_units" FROM ${APP_DB_ROLE}`);
  }

  /** Only while there is one branch: merging the numbers of several branches back is not possible. */
  public async down(q: QueryRunner): Promise<void> {
    const [{ n }] = (await q.query('SELECT count(*)::int AS n FROM branches')) as { n: number }[];
    if (n > 1) throw new Error('Cannot revert Branches: there is more than one branch');
    await q.query('DROP INDEX "uq_queue_tickets_date_number"');
    await q.query('DROP INDEX "uq_day_closures_date"');
    await q.query('DROP INDEX "uq_contracts_number"');
    await q.query('DROP INDEX "uq_reagents_name"');
    const [{ name }] = (await q.query(
      `SELECT conname AS name FROM pg_constraint WHERE conrelid = 'queue_counters'::regclass AND contype = 'p'`,
    )) as { name: string }[];
    await q.query(`ALTER TABLE "queue_counters" DROP CONSTRAINT "${name}", ADD CONSTRAINT "${name}" PRIMARY KEY ("queue_date", "prefix")`);
    await q.query('ALTER TABLE "reagent_norm_stages" DROP CONSTRAINT "pk_reagent_norm_stages", ADD CONSTRAINT "pk_reagent_norm_stages" PRIMARY KEY ("service_id", "position")');
    for (const table of [...FIRST_BRANCH_TABLES.map((t) => t.table), ...BRANCH_JOURNALS]) {
      await q.query(`DROP TRIGGER "trg_${table}_branch" ON "${table}"`);
    }
    await q.query('DROP POLICY "head_office_names" ON "users"');
    await q.query('ALTER TABLE "users" DROP CONSTRAINT "chk_users_branch"');
    for (const table of [...FIRST_BRANCH_TABLES.map((t) => t.table), ...BRANCH_JOURNALS, 'users']) {
      await q.query(`DROP POLICY "branch_scope" ON "${table}"`);
      await q.query(`ALTER TABLE "${table}" NO FORCE ROW LEVEL SECURITY`);
      await q.query(`ALTER TABLE "${table}" DISABLE ROW LEVEL SECURITY`);
      await q.query(`ALTER TABLE "${table}" DROP COLUMN "branch_id"`);
    }
    await q.query('CREATE UNIQUE INDEX "uq_queue_tickets_date_number" ON "queue_tickets" ("queue_date", "ticket_number")');
    await q.query('CREATE UNIQUE INDEX "uq_day_closures_date" ON "day_closures" ("date")');
    await q.query('CREATE UNIQUE INDEX "uq_contracts_number" ON "contracts" ("contract_number")');
    await q.query('CREATE UNIQUE INDEX "uq_reagents_name" ON "reagents" (lower("name"))');
    await q.query('DROP FUNCTION branch_guard()');
    await q.query('DROP FUNCTION branch_from_actor()');
    await q.query('DROP FUNCTION app_default_branch()');
    await q.query('DROP TABLE "branches"');
    await q.query('ALTER TABLE "patients" DROP COLUMN "district_id", DROP COLUMN "region_id"');
    await q.query('DROP TABLE "geo_units"');
    await q.query('DROP TABLE "geo_regions"');
    // The role stays: it may be used by another database of the same server.
  }
}
