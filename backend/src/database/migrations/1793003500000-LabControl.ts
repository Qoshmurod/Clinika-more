import { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_CODES = ['ANALYZER_COUNTS_ENTER', 'CONTROL_REPORTS_VIEW', 'REAGENT_NORMS_MANAGE', 'INVENTORY_COUNT', 'REAGENT_WRITEOFF_APPROVE'];

/**
 * Anti-theft controls. Existing data is not changed: results stored before this migration keep working without the
 * payment rule (requires_payment = false), new results default to true; existing reagent movements get no source.
 */
export class LabControl1793003500000 implements MigrationInterface {
  name = 'LabControl1793003500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "lab_results" ADD "requires_payment" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "lab_results" ALTER COLUMN "requires_payment" SET DEFAULT true`);
    await queryRunner.query(`ALTER TABLE "reagent_movements" ADD "source" varchar(10)`);
    await queryRunner.query(`ALTER TABLE "reagent_movements" ADD CONSTRAINT "chk_reagent_movements_source" CHECK ("source" IS NULL OR "source" IN ('NORM', 'INVENTORY', 'WRITEOFF'))`);

    await queryRunner.query(`
      CREATE TABLE "service_analyzers" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "service_id" uuid NOT NULL,
        "equipment_id" uuid NOT NULL,
        "runs" smallint NOT NULL DEFAULT 1,
        CONSTRAINT "pk_service_analyzers" PRIMARY KEY ("id"),
        CONSTRAINT "uq_service_analyzers" UNIQUE ("service_id", "equipment_id"),
        CONSTRAINT "chk_service_analyzers_runs" CHECK ("runs" BETWEEN 1 AND 100),
        CONSTRAINT "fk_service_analyzers_service" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_service_analyzers_equipment" FOREIGN KEY ("equipment_id") REFERENCES "equipment"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`CREATE INDEX "idx_service_analyzers_service" ON "service_analyzers" ("service_id")`);
    await queryRunner.query(`CREATE INDEX "idx_service_analyzers_equipment" ON "service_analyzers" ("equipment_id")`);

    await queryRunner.query(`
      CREATE TABLE "analyzer_counts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "equipment_id" uuid NOT NULL,
        "day" date NOT NULL,
        "reading_start" bigint NOT NULL,
        "reading_end" bigint NOT NULL,
        "qc_runs" int NOT NULL DEFAULT 0,
        "repeat_runs" int NOT NULL DEFAULT 0,
        "note" varchar(500),
        "entered_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "corrected_at" timestamptz,
        "corrected_by_id" uuid,
        "correction_reason" varchar(500),
        CONSTRAINT "pk_analyzer_counts" PRIMARY KEY ("id"),
        CONSTRAINT "uq_analyzer_counts_day" UNIQUE ("equipment_id", "day"),
        CONSTRAINT "chk_analyzer_counts_values" CHECK ("reading_start" >= 0 AND "reading_end" >= "reading_start" AND "qc_runs" >= 0 AND "repeat_runs" >= 0),
        CONSTRAINT "fk_analyzer_counts_equipment" FOREIGN KEY ("equipment_id") REFERENCES "equipment"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_analyzer_counts_entered_by" FOREIGN KEY ("entered_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_analyzer_counts_corrected_by" FOREIGN KEY ("corrected_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_analyzer_counts_day" ON "analyzer_counts" ("day")`);

    await queryRunner.query(`
      CREATE TABLE "reagent_norms" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "service_id" uuid NOT NULL,
        "reagent_id" uuid NOT NULL,
        "amount" numeric(14,3) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_reagent_norms" PRIMARY KEY ("id"),
        CONSTRAINT "uq_reagent_norms" UNIQUE ("service_id", "reagent_id"),
        CONSTRAINT "chk_reagent_norms_amount" CHECK ("amount" > 0),
        CONSTRAINT "fk_reagent_norms_service" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_reagent_norms_reagent" FOREIGN KEY ("reagent_id") REFERENCES "reagents"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`CREATE INDEX "idx_reagent_norms_service" ON "reagent_norms" ("service_id")`);
    await queryRunner.query(`CREATE INDEX "idx_reagent_norms_reagent" ON "reagent_norms" ("reagent_id")`);

    await queryRunner.query(`
      CREATE TABLE "reagent_norm_runs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "day" date NOT NULL,
        "reagent_id" uuid NOT NULL,
        "tests" int NOT NULL,
        "expected" numeric(14,3) NOT NULL,
        "deducted" numeric(14,3) NOT NULL,
        "shortfall" numeric(14,3) NOT NULL,
        "movement_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_reagent_norm_runs" PRIMARY KEY ("id"),
        CONSTRAINT "uq_reagent_norm_runs" UNIQUE ("day", "reagent_id"),
        CONSTRAINT "fk_reagent_norm_runs_reagent" FOREIGN KEY ("reagent_id") REFERENCES "reagents"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_reagent_norm_runs_movement" FOREIGN KEY ("movement_id") REFERENCES "reagent_movements"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_reagent_norm_runs_reagent" ON "reagent_norm_runs" ("reagent_id")`);

    await queryRunner.query(`
      CREATE TABLE "reagent_inventories" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "status" varchar(10) NOT NULL DEFAULT 'DRAFT',
        "note" varchar(500),
        "counted_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "confirmed_by_id" uuid,
        "confirmed_at" timestamptz,
        "cancelled_at" timestamptz,
        CONSTRAINT "pk_reagent_inventories" PRIMARY KEY ("id"),
        CONSTRAINT "chk_reagent_inventories_status" CHECK ("status" IN ('DRAFT', 'CONFIRMED', 'CANCELLED')),
        CONSTRAINT "fk_reagent_inventories_counted_by" FOREIGN KEY ("counted_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_reagent_inventories_confirmed_by" FOREIGN KEY ("confirmed_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_reagent_inventories_created" ON "reagent_inventories" ("created_at")`);
    await queryRunner.query(`
      CREATE TABLE "reagent_inventory_lines" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "inventory_id" uuid NOT NULL,
        "reagent_id" uuid NOT NULL,
        "counted" numeric(14,3) NOT NULL,
        "system_qty" numeric(14,3),
        "diff" numeric(14,3),
        "movement_id" uuid,
        CONSTRAINT "pk_reagent_inventory_lines" PRIMARY KEY ("id"),
        CONSTRAINT "uq_reagent_inventory_lines" UNIQUE ("inventory_id", "reagent_id"),
        CONSTRAINT "chk_reagent_inventory_lines_counted" CHECK ("counted" >= 0),
        CONSTRAINT "fk_reagent_inventory_lines_inventory" FOREIGN KEY ("inventory_id") REFERENCES "reagent_inventories"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_reagent_inventory_lines_reagent" FOREIGN KEY ("reagent_id") REFERENCES "reagents"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_reagent_inventory_lines_movement" FOREIGN KEY ("movement_id") REFERENCES "reagent_movements"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_reagent_inventory_lines_reagent" ON "reagent_inventory_lines" ("reagent_id")`);

    await queryRunner.query(`
      CREATE TABLE "reagent_writeoffs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "reagent_id" uuid NOT NULL,
        "quantity" numeric(14,3) NOT NULL,
        "reason" varchar(15) NOT NULL,
        "note" varchar(500),
        "status" varchar(10) NOT NULL DEFAULT 'PENDING',
        "requested_by_id" uuid,
        "requested_at" timestamptz NOT NULL DEFAULT now(),
        "decided_by_id" uuid,
        "decided_at" timestamptz,
        "decision_note" varchar(500),
        "movement_id" uuid,
        CONSTRAINT "pk_reagent_writeoffs" PRIMARY KEY ("id"),
        CONSTRAINT "chk_reagent_writeoffs_quantity" CHECK ("quantity" > 0),
        CONSTRAINT "chk_reagent_writeoffs_status" CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED')),
        CONSTRAINT "chk_reagent_writeoffs_reason" CHECK ("reason" IN ('EXPIRED', 'DAMAGED', 'SPILLED', 'CALIBRATION', 'OTHER')),
        CONSTRAINT "fk_reagent_writeoffs_reagent" FOREIGN KEY ("reagent_id") REFERENCES "reagents"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_reagent_writeoffs_requested_by" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_reagent_writeoffs_decided_by" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_reagent_writeoffs_movement" FOREIGN KEY ("movement_id") REFERENCES "reagent_movements"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_reagent_writeoffs_status" ON "reagent_writeoffs" ("status", "requested_at")`);
    await queryRunner.query(`CREATE INDEX "idx_reagent_writeoffs_reagent" ON "reagent_writeoffs" ("reagent_id")`);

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
    await queryRunner.query(`DROP TABLE "reagent_writeoffs"`);
    await queryRunner.query(`DROP TABLE "reagent_inventory_lines"`);
    await queryRunner.query(`DROP TABLE "reagent_inventories"`);
    await queryRunner.query(`DROP TABLE "reagent_norm_runs"`);
    await queryRunner.query(`DROP TABLE "reagent_norms"`);
    await queryRunner.query(`DROP TABLE "analyzer_counts"`);
    await queryRunner.query(`DROP TABLE "service_analyzers"`);
    await queryRunner.query(`ALTER TABLE "reagent_movements" DROP CONSTRAINT "chk_reagent_movements_source"`);
    await queryRunner.query(`ALTER TABLE "reagent_movements" DROP COLUMN "source"`);
    await queryRunner.query(`ALTER TABLE "lab_results" DROP COLUMN "requires_payment"`);
  }
}
