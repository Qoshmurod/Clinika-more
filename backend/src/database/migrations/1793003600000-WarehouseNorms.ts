import { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_CODES = ['CONTROL_RUNS_ENTER'];

/**
 * Warehouse expense logic for the virology / bacteriology labs: norms with 6 decimals and dry culture media
 * (liters × g/L), control runs (nazorat) that are deducted like patient tests, and the exact expected use per day.
 * Existing norms and runs keep their values (widening numeric scale is lossless).
 */
export class WarehouseNorms1793003600000 implements MigrationInterface {
  name = 'WarehouseNorms1793003600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "reagent_norms" ALTER COLUMN "amount" TYPE numeric(18,6)`);
    await queryRunner.query(`ALTER TABLE "reagent_norms" ADD "medium_liters" numeric(12,4)`);
    await queryRunner.query(`ALTER TABLE "reagent_norms" ADD "powder_grams_per_liter" numeric(12,3)`);
    await queryRunner.query(
      `ALTER TABLE "reagent_norms" ADD CONSTRAINT "chk_reagent_norms_medium" CHECK (("medium_liters" IS NULL AND "powder_grams_per_liter" IS NULL) OR ("medium_liters" > 0 AND "powder_grams_per_liter" > 0))`,
    );
    await queryRunner.query(`ALTER TABLE "reagent_norm_runs" ALTER COLUMN "expected" TYPE numeric(18,6)`);
    await queryRunner.query(`ALTER TABLE "reagent_norm_runs" ADD "controls" int NOT NULL DEFAULT 0`);

    await queryRunner.query(`
      CREATE TABLE "reagent_control_runs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "day" date NOT NULL,
        "service_id" uuid NOT NULL,
        "runs" int NOT NULL,
        "note" varchar(500),
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "cancelled_at" timestamptz,
        "cancelled_by_id" uuid,
        "cancel_reason" varchar(500),
        CONSTRAINT "pk_reagent_control_runs" PRIMARY KEY ("id"),
        CONSTRAINT "chk_reagent_control_runs_runs" CHECK ("runs" BETWEEN 1 AND 10000),
        CONSTRAINT "fk_reagent_control_runs_service" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_reagent_control_runs_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_reagent_control_runs_cancelled_by" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_reagent_control_runs_day" ON "reagent_control_runs" ("day", "service_id")`);
    await queryRunner.query(`CREATE INDEX "idx_reagent_control_runs_service" ON "reagent_control_runs" ("service_id")`);

    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission")
       SELECT r."id", c.code FROM "roles" r CROSS JOIN unnest($1::varchar[]) AS c(code) WHERE lower(r."name") = 'administrator'
       ON CONFLICT DO NOTHING`,
      [NEW_CODES],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" = ANY($1::varchar[])`, [NEW_CODES]);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" = ANY($1::varchar[])`, [NEW_CODES]);
    await queryRunner.query(`DROP TABLE "reagent_control_runs"`);
    await queryRunner.query(`ALTER TABLE "reagent_norm_runs" DROP COLUMN "controls"`);
    // Narrowing back rounds the stored values to 3 decimals.
    await queryRunner.query(`ALTER TABLE "reagent_norm_runs" ALTER COLUMN "expected" TYPE numeric(14,3)`);
    await queryRunner.query(`ALTER TABLE "reagent_norms" DROP CONSTRAINT "chk_reagent_norms_medium"`);
    await queryRunner.query(`ALTER TABLE "reagent_norms" DROP COLUMN "powder_grams_per_liter"`);
    await queryRunner.query(`ALTER TABLE "reagent_norms" DROP COLUMN "medium_liters"`);
    await queryRunner.query(`UPDATE "reagent_norms" SET "amount" = greatest(round("amount", 3), 0.001)`);
    await queryRunner.query(`ALTER TABLE "reagent_norms" ALTER COLUMN "amount" TYPE numeric(14,3)`);
  }
}
