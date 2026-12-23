import { MigrationInterface, QueryRunner } from 'typeorm';

/** ELISA and PCR runs. Assays are entered by the laboratory from its kit instructions: none are created here. */
export class LabRuns1793006000000 implements MigrationInterface {
  name = 'LabRuns1793006000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "lab_assays" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" varchar(200) NOT NULL,
        "test_id" uuid NOT NULL,
        "reagent_id" uuid,
        "instruction" varchar(300),
        "rules" jsonb NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_lab_assays" PRIMARY KEY ("id"),
        CONSTRAINT "fk_lab_assays_test" FOREIGN KEY ("test_id") REFERENCES "lab_tests"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_assays_reagent" FOREIGN KEY ("reagent_id") REFERENCES "reagents"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_lab_assays_name" ON "lab_assays" (lower("name"))`);
    await queryRunner.query(`CREATE INDEX "idx_lab_assays_test" ON "lab_assays" ("test_id")`);

    await queryRunner.query(`
      CREATE TABLE "lab_run_counters" (
        "year" smallint NOT NULL,
        "last_number" integer NOT NULL,
        CONSTRAINT "pk_lab_run_counters" PRIMARY KEY ("year")
      )`);

    await queryRunner.query(`
      CREATE TABLE "lab_runs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "run_number" varchar(20) NOT NULL,
        "assay_id" uuid NOT NULL,
        "assay_name" varchar(200) NOT NULL,
        "test_id" uuid NOT NULL,
        "test_name" varchar(200) NOT NULL,
        "rules" jsonb NOT NULL,
        "day" date NOT NULL,
        "kit_lot" varchar(60),
        "kit_expires_on" date,
        "equipment_id" uuid,
        "note" varchar(500),
        "status" varchar(10) NOT NULL DEFAULT 'DRAFT',
        "is_valid" boolean,
        "cutoff" numeric(12,4),
        "problems" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "created_by_id" uuid,
        "completed_at" timestamptz,
        "completed_by_id" uuid,
        "cancelled_at" timestamptz,
        "cancelled_by_id" uuid,
        "cancel_reason" varchar(500),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_lab_runs" PRIMARY KEY ("id"),
        CONSTRAINT "chk_lab_runs_status" CHECK ("status" IN ('DRAFT', 'COMPLETED', 'CANCELLED')),
        CONSTRAINT "chk_lab_runs_valid" CHECK (("status" = 'DRAFT') = ("is_valid" IS NULL)),
        CONSTRAINT "fk_lab_runs_assay" FOREIGN KEY ("assay_id") REFERENCES "lab_assays"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_runs_test" FOREIGN KEY ("test_id") REFERENCES "lab_tests"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_runs_equipment" FOREIGN KEY ("equipment_id") REFERENCES "equipment"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_runs_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_runs_completed_by" FOREIGN KEY ("completed_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_runs_cancelled_by" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_lab_runs_number" ON "lab_runs" ("run_number")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_runs_day" ON "lab_runs" ("day")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_runs_assay" ON "lab_runs" ("assay_id")`);

    await queryRunner.query(`
      CREATE TABLE "lab_run_wells" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "run_id" uuid NOT NULL,
        "position" varchar(3) NOT NULL,
        "control_code" varchar(20),
        "sample_id" uuid,
        "value" numeric(12,4),
        "no_signal" boolean NOT NULL DEFAULT false,
        "internal_control" numeric(12,4),
        "ratio" numeric(12,3),
        "outcome" varchar(10),
        "report_id" uuid,
        "transfer_skip" varchar(15),
        CONSTRAINT "pk_lab_run_wells" PRIMARY KEY ("id"),
        CONSTRAINT "uq_lab_run_wells_position" UNIQUE ("run_id", "position"),
        CONSTRAINT "uq_lab_run_wells_sample" UNIQUE ("run_id", "sample_id"),
        CONSTRAINT "chk_lab_run_wells_content" CHECK (("control_code" IS NULL) <> ("sample_id" IS NULL)),
        CONSTRAINT "chk_lab_run_wells_no_signal" CHECK (NOT "no_signal" OR "value" IS NULL),
        CONSTRAINT "fk_lab_run_wells_run" FOREIGN KEY ("run_id") REFERENCES "lab_runs"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_lab_run_wells_sample" FOREIGN KEY ("sample_id") REFERENCES "lab_samples"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_run_wells_report" FOREIGN KEY ("report_id") REFERENCES "lab_reports"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_lab_run_wells_sample" ON "lab_run_wells" ("sample_id")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_run_wells_report" ON "lab_run_wells" ("report_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['lab_run_wells', 'lab_runs', 'lab_run_counters', 'lab_assays']) await queryRunner.query(`DROP TABLE "${table}"`);
  }
}
