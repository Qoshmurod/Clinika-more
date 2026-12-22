import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Structured lab results and result verification.
 * - `lab_tests` (analytes with unit and type), `lab_test_ranges` (reference ranges by sex and age),
 *   `service_lab_tests` (which analytes a service includes)
 * - `lab_reports` + `lab_report_values` (entered by the laborant, approved by the lab head)
 * - `lab_results` gets: `verify_code` (QR check, filled for every existing row), `released_at` (null = waiting for
 *   approval; every existing row is released at its upload time, so nothing changes for files already sent) and
 *   `lab_report_id` (the report the file was generated from)
 * Existing rows are only extended, never changed in meaning. New permissions go to the Administrator role.
 */
export class LabReports1793003000000 implements MigrationInterface {
  name = 'LabReports1793003000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "lab_tests" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "code" varchar(30) NOT NULL,
        "name" varchar(200) NOT NULL,
        "unit" varchar(30),
        "result_type" varchar(10) NOT NULL DEFAULT 'NUMBER',
        "options" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "decimals" smallint NOT NULL DEFAULT 1,
        "method" varchar(200),
        "sort_order" integer NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_lab_tests" PRIMARY KEY ("id"),
        CONSTRAINT "chk_lab_tests_type" CHECK ("result_type" IN ('NUMBER', 'TEXT', 'OPTION')),
        CONSTRAINT "chk_lab_tests_decimals" CHECK ("decimals" BETWEEN 0 AND 4)
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_lab_tests_code" ON "lab_tests" (lower("code"))`);
    await queryRunner.query(`
      CREATE TABLE "lab_test_ranges" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "test_id" uuid NOT NULL,
        "gender" varchar(6),
        "age_from_months" integer,
        "age_to_months" integer,
        "low" numeric(14,4),
        "high" numeric(14,4),
        "critical_low" numeric(14,4),
        "critical_high" numeric(14,4),
        "normal_text" varchar(100),
        "label" varchar(100),
        CONSTRAINT "pk_lab_test_ranges" PRIMARY KEY ("id"),
        CONSTRAINT "chk_lab_test_ranges_gender" CHECK ("gender" IS NULL OR "gender" IN ('MALE', 'FEMALE')),
        CONSTRAINT "chk_lab_test_ranges_age" CHECK (("age_from_months" IS NULL OR "age_from_months" >= 0) AND ("age_to_months" IS NULL OR "age_from_months" IS NULL OR "age_to_months" > "age_from_months")),
        CONSTRAINT "chk_lab_test_ranges_bounds" CHECK ("low" IS NULL OR "high" IS NULL OR "high" >= "low"),
        CONSTRAINT "fk_lab_test_ranges_test" FOREIGN KEY ("test_id") REFERENCES "lab_tests"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`CREATE INDEX "idx_lab_test_ranges_test" ON "lab_test_ranges" ("test_id")`);
    await queryRunner.query(`
      CREATE TABLE "service_lab_tests" (
        "service_id" uuid NOT NULL,
        "test_id" uuid NOT NULL,
        "sort_order" integer NOT NULL DEFAULT 0,
        CONSTRAINT "pk_service_lab_tests" PRIMARY KEY ("service_id", "test_id"),
        CONSTRAINT "fk_service_lab_tests_service" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_service_lab_tests_test" FOREIGN KEY ("test_id") REFERENCES "lab_tests"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`CREATE INDEX "idx_service_lab_tests_test" ON "service_lab_tests" ("test_id")`);

    await queryRunner.query(`
      CREATE TABLE "lab_reports" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "patient_id" uuid NOT NULL,
        "queue_ticket_id" uuid,
        "title" varchar(200) NOT NULL,
        "conclusion" varchar(2000),
        "status" varchar(10) NOT NULL DEFAULT 'DRAFT',
        "created_by_id" uuid,
        "submitted_at" timestamptz,
        "submitted_by_id" uuid,
        "approved_at" timestamptz,
        "approved_by_id" uuid,
        "returned_at" timestamptz,
        "return_reason" varchar(500),
        "lab_result_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_lab_reports" PRIMARY KEY ("id"),
        CONSTRAINT "chk_lab_reports_status" CHECK ("status" IN ('DRAFT', 'SUBMITTED', 'APPROVED')),
        CONSTRAINT "fk_lab_reports_patient" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_reports_ticket" FOREIGN KEY ("queue_ticket_id") REFERENCES "queue_tickets"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_reports_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_reports_submitted_by" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_reports_approved_by" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_reports_result" FOREIGN KEY ("lab_result_id") REFERENCES "lab_results"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_lab_reports_patient" ON "lab_reports" ("patient_id", "created_at")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_reports_status" ON "lab_reports" ("status", "updated_at")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_reports_ticket" ON "lab_reports" ("queue_ticket_id")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_reports_result" ON "lab_reports" ("lab_result_id")`);
    await queryRunner.query(`
      CREATE TABLE "lab_report_values" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "report_id" uuid NOT NULL,
        "test_id" uuid NOT NULL,
        "test_code" varchar(30) NOT NULL,
        "test_name" varchar(200) NOT NULL,
        "unit" varchar(30),
        "result_type" varchar(10) NOT NULL,
        "value_numeric" numeric(14,4),
        "value_text" varchar(200),
        "ref_low" numeric(14,4),
        "ref_high" numeric(14,4),
        "ref_text" varchar(100),
        "flag" varchar(2),
        "sort_order" integer NOT NULL DEFAULT 0,
        CONSTRAINT "pk_lab_report_values" PRIMARY KEY ("id"),
        CONSTRAINT "uq_lab_report_values_test" UNIQUE ("report_id", "test_id"),
        CONSTRAINT "chk_lab_report_values_flag" CHECK ("flag" IS NULL OR "flag" IN ('N', 'L', 'H', 'LL', 'HH', 'A')),
        CONSTRAINT "fk_lab_report_values_report" FOREIGN KEY ("report_id") REFERENCES "lab_reports"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_lab_report_values_test" FOREIGN KEY ("test_id") REFERENCES "lab_tests"("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`CREATE INDEX "idx_lab_report_values_test" ON "lab_report_values" ("test_id")`);

    // lab_results: QR verification code (every row gets one), release (approval) time, source report
    await queryRunner.query(`ALTER TABLE "lab_results" ADD COLUMN "verify_code" varchar(16)`);
    await queryRunner.query(`UPDATE "lab_results" SET "verify_code" = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)) WHERE "verify_code" IS NULL`);
    await queryRunner.query(`ALTER TABLE "lab_results" ALTER COLUMN "verify_code" SET NOT NULL`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_lab_results_verify_code" ON "lab_results" ("verify_code")`);
    await queryRunner.query(`ALTER TABLE "lab_results" ADD COLUMN "released_at" timestamptz`);
    await queryRunner.query(`ALTER TABLE "lab_results" ADD COLUMN "released_by_id" uuid`);
    await queryRunner.query(`UPDATE "lab_results" SET "released_at" = "created_at", "released_by_id" = "created_by_id" WHERE "released_at" IS NULL`);
    await queryRunner.query(
      `ALTER TABLE "lab_results" ADD CONSTRAINT "fk_lab_results_released_by" FOREIGN KEY ("released_by_id") REFERENCES "users"("id") ON DELETE SET NULL`,
    );
    await queryRunner.query(`CREATE INDEX "idx_lab_results_unreleased" ON "lab_results" ("created_at") WHERE "released_at" IS NULL`);
    await queryRunner.query(`ALTER TABLE "lab_results" ADD COLUMN "lab_report_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "lab_results" ADD CONSTRAINT "fk_lab_results_report" FOREIGN KEY ("lab_report_id") REFERENCES "lab_reports"("id") ON DELETE SET NULL`,
    );

    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission")
       SELECT r."id", p.code FROM "roles" r CROSS JOIN (VALUES ('LAB_TESTS_MANAGE'), ('LAB_REPORTS_ENTER'), ('LAB_REPORTS_APPROVE')) AS p(code)
       WHERE lower(r."name") = 'administrator'
       ON CONFLICT DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" IN ('LAB_TESTS_MANAGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE')`);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" IN ('LAB_TESTS_MANAGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE')`);
    await queryRunner.query(`ALTER TABLE "lab_results" DROP CONSTRAINT "fk_lab_results_report"`);
    await queryRunner.query(`ALTER TABLE "lab_results" DROP COLUMN "lab_report_id"`);
    // the old code has no approval step: after a rollback every file is visible to the patient again
    await queryRunner.query(`ALTER TABLE "lab_results" DROP CONSTRAINT "fk_lab_results_released_by"`);
    await queryRunner.query(`DROP INDEX "idx_lab_results_unreleased"`);
    await queryRunner.query(`ALTER TABLE "lab_results" DROP COLUMN "released_by_id"`);
    await queryRunner.query(`ALTER TABLE "lab_results" DROP COLUMN "released_at"`);
    await queryRunner.query(`DROP INDEX "uq_lab_results_verify_code"`);
    await queryRunner.query(`ALTER TABLE "lab_results" DROP COLUMN "verify_code"`);
    await queryRunner.query(`DROP TABLE "lab_report_values"`);
    await queryRunner.query(`DROP TABLE "lab_reports"`);
    await queryRunner.query(`DROP TABLE "service_lab_tests"`);
    await queryRunner.query(`DROP TABLE "lab_test_ranges"`);
    await queryRunner.query(`DROP TABLE "lab_tests"`);
  }
}
