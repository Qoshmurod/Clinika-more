import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lab equipment (verification / service due dates, device log) and internal quality control (control materials and
 * results checked with Westgard rules). New tables only. The Administrator role gets the four new permissions.
 */
export class EquipmentQc1793003300000 implements MigrationInterface {
  name = 'EquipmentQc1793003300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "equipment" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" varchar(200) NOT NULL,
        "model" varchar(200),
        "manufacturer" varchar(200),
        "serial_number" varchar(100),
        "inventory_number" varchar(100),
        "department_id" uuid,
        "location" varchar(200),
        "commissioned_on" date,
        "status" varchar(15) NOT NULL DEFAULT 'ACTIVE',
        "verification_interval_months" integer,
        "last_verified_on" date,
        "next_verification_on" date,
        "service_interval_months" integer,
        "last_serviced_on" date,
        "next_service_on" date,
        "verification_alert" smallint NOT NULL DEFAULT 0,
        "service_alert" smallint NOT NULL DEFAULT 0,
        "note" varchar(1000),
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_equipment" PRIMARY KEY ("id"),
        CONSTRAINT "chk_equipment_status" CHECK ("status" IN ('ACTIVE', 'REPAIR', 'DECOMMISSIONED')),
        CONSTRAINT "chk_equipment_alerts" CHECK ("verification_alert" BETWEEN 0 AND 2 AND "service_alert" BETWEEN 0 AND 2),
        CONSTRAINT "chk_equipment_intervals" CHECK (("verification_interval_months" IS NULL OR "verification_interval_months" > 0) AND ("service_interval_months" IS NULL OR "service_interval_months" > 0)),
        CONSTRAINT "fk_equipment_department" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_equipment_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_equipment_department" ON "equipment" ("department_id")`);
    await queryRunner.query(`CREATE INDEX "idx_equipment_inventory" ON "equipment" ("inventory_number")`);
    await queryRunner.query(`CREATE INDEX "idx_equipment_next_verification" ON "equipment" ("next_verification_on")`);
    await queryRunner.query(`CREATE INDEX "idx_equipment_next_service" ON "equipment" ("next_service_on")`);
    await queryRunner.query(`
      CREATE TABLE "equipment_events" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "equipment_id" uuid NOT NULL,
        "type" varchar(15) NOT NULL,
        "done_on" date NOT NULL,
        "valid_until" date,
        "document_number" varchar(100),
        "performed_by" varchar(200),
        "cost" numeric(14,2),
        "note" varchar(1000),
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_equipment_events" PRIMARY KEY ("id"),
        CONSTRAINT "chk_equipment_events_type" CHECK ("type" IN ('VERIFICATION', 'SERVICE', 'REPAIR', 'NOTE')),
        CONSTRAINT "fk_equipment_events_equipment" FOREIGN KEY ("equipment_id") REFERENCES "equipment"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_equipment_events_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_equipment_events_equipment_day" ON "equipment_events" ("equipment_id", "done_on")`);
    await queryRunner.query(`
      CREATE TABLE "qc_materials" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "equipment_id" uuid,
        "test_id" uuid,
        "analyte" varchar(200) NOT NULL,
        "level" varchar(50) NOT NULL,
        "lot_number" varchar(100),
        "expires_on" date,
        "unit" varchar(30),
        "target_mean" numeric(14,4) NOT NULL,
        "target_sd" numeric(14,4) NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_qc_materials" PRIMARY KEY ("id"),
        CONSTRAINT "chk_qc_materials_sd" CHECK ("target_sd" > 0),
        CONSTRAINT "fk_qc_materials_equipment" FOREIGN KEY ("equipment_id") REFERENCES "equipment"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_qc_materials_test" FOREIGN KEY ("test_id") REFERENCES "lab_tests"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_qc_materials_equipment" ON "qc_materials" ("equipment_id")`);
    await queryRunner.query(`
      CREATE TABLE "qc_results" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "material_id" uuid NOT NULL,
        "measured_at" timestamptz NOT NULL,
        "value" numeric(14,4) NOT NULL,
        "z" numeric(8,3) NOT NULL,
        "status" varchar(10) NOT NULL,
        "rules" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "note" varchar(500),
        "corrective_action" varchar(500),
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_qc_results" PRIMARY KEY ("id"),
        CONSTRAINT "chk_qc_results_status" CHECK ("status" IN ('OK', 'WARNING', 'REJECT')),
        CONSTRAINT "fk_qc_results_material" FOREIGN KEY ("material_id") REFERENCES "qc_materials"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_qc_results_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_qc_results_material_time" ON "qc_results" ("material_id", "measured_at")`);
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission")
       SELECT r."id", p.code FROM "roles" r CROSS JOIN (VALUES ('EQUIPMENT_VIEW'), ('EQUIPMENT_MANAGE'), ('QC_ENTER'), ('QC_MANAGE')) AS p(code)
       WHERE lower(r."name") = 'administrator'
       ON CONFLICT DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" IN ('EQUIPMENT_VIEW', 'EQUIPMENT_MANAGE', 'QC_ENTER', 'QC_MANAGE')`);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" IN ('EQUIPMENT_VIEW', 'EQUIPMENT_MANAGE', 'QC_ENTER', 'QC_MANAGE')`);
    await queryRunner.query(`DROP TABLE "qc_results"`);
    await queryRunner.query(`DROP TABLE "qc_materials"`);
    await queryRunner.query(`DROP TABLE "equipment_events"`);
    await queryRunner.query(`DROP TABLE "equipment"`);
  }
}
