import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Reagent / consumable stock: `reagents` (running stock, minimum, last alert level) and the append-only
 * `reagent_movements` ledger. The Administrator preset role gets the three new REAGENTS_* rights.
 */
export class Reagents1793002800000 implements MigrationInterface {
  name = 'Reagents1793002800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "reagents" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" varchar(200) NOT NULL,
        "unit" varchar(30) NOT NULL,
        "department_id" uuid,
        "quantity" numeric(14,3) NOT NULL DEFAULT 0,
        "min_quantity" numeric(14,3) NOT NULL DEFAULT 0,
        "alert_level" smallint NOT NULL DEFAULT 0,
        "note" varchar(500),
        "is_active" boolean NOT NULL DEFAULT true,
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_reagents" PRIMARY KEY ("id"),
        CONSTRAINT "chk_reagents_amounts" CHECK ("quantity" >= 0 AND "min_quantity" >= 0 AND "alert_level" BETWEEN 0 AND 2),
        CONSTRAINT "fk_reagents_department" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_reagents_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_reagents_name" ON "reagents" (lower("name"))`);
    await queryRunner.query(`CREATE INDEX "idx_reagents_department" ON "reagents" ("department_id")`);
    await queryRunner.query(`
      CREATE TABLE "reagent_movements" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "reagent_id" uuid NOT NULL,
        "type" varchar(10) NOT NULL,
        "change" numeric(14,3) NOT NULL,
        "balance_after" numeric(14,3) NOT NULL,
        "note" varchar(500),
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_reagent_movements" PRIMARY KEY ("id"),
        CONSTRAINT "chk_reagent_movements_amounts" CHECK ("change" <> 0 AND "balance_after" >= 0),
        CONSTRAINT "chk_reagent_movements_type" CHECK ("type" IN ('IN', 'OUT', 'ADJUST')),
        CONSTRAINT "fk_reagent_movements_reagent" FOREIGN KEY ("reagent_id") REFERENCES "reagents"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_reagent_movements_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_reagent_movements_reagent_created" ON "reagent_movements" ("reagent_id", "created_at")`);
    await queryRunner.query(`CREATE INDEX "idx_reagent_movements_created_by" ON "reagent_movements" ("created_by_id")`);
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission")
       SELECT r."id", p.code FROM "roles" r CROSS JOIN (VALUES ('REAGENTS_VIEW'), ('REAGENTS_STOCK'), ('REAGENTS_MANAGE')) AS p(code)
       WHERE lower(r."name") = 'administrator'
       ON CONFLICT DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" IN ('REAGENTS_VIEW', 'REAGENTS_STOCK', 'REAGENTS_MANAGE')`);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" IN ('REAGENTS_VIEW', 'REAGENTS_STOCK', 'REAGENTS_MANAGE')`);
    await queryRunner.query(`DROP TABLE "reagent_movements"`);
    await queryRunner.query(`DROP TABLE "reagents"`);
  }
}
