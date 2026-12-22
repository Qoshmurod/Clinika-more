import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lab samples with barcode labels (`lab_samples`, daily barcode counter `lab_sample_counters`). New tables only:
 * existing rows are not touched. The Administrator preset role gets SAMPLES_VIEW and SAMPLES_MANAGE.
 */
export class LabSamples1793002900000 implements MigrationInterface {
  name = 'LabSamples1793002900000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "lab_sample_counters" (
        "day" date NOT NULL,
        "last_number" integer NOT NULL,
        CONSTRAINT "pk_lab_sample_counters" PRIMARY KEY ("day")
      )`);
    await queryRunner.query(`
      CREATE TABLE "lab_samples" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "barcode" varchar(20) NOT NULL,
        "patient_id" uuid NOT NULL,
        "queue_ticket_id" uuid,
        "sample_type" varchar(100) NOT NULL,
        "note" varchar(500),
        "status" varchar(15) NOT NULL,
        "received_at" timestamptz NOT NULL,
        "received_by_id" uuid,
        "analysis_started_at" timestamptz,
        "analysis_started_by_id" uuid,
        "ready_at" timestamptz,
        "ready_by_id" uuid,
        "rejected_at" timestamptz,
        "reject_reason" varchar(500),
        "replaces_sample_id" uuid,
        "rejection_notified_at" timestamptz,
        "lab_result_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_lab_samples" PRIMARY KEY ("id"),
        CONSTRAINT "chk_lab_samples_status" CHECK ("status" IN ('RECEIVED', 'IN_ANALYSIS', 'READY', 'REJECTED')),
        CONSTRAINT "fk_lab_samples_patient" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_samples_ticket" FOREIGN KEY ("queue_ticket_id") REFERENCES "queue_tickets"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_samples_received_by" FOREIGN KEY ("received_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_samples_analysis_by" FOREIGN KEY ("analysis_started_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_samples_ready_by" FOREIGN KEY ("ready_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_samples_replaces" FOREIGN KEY ("replaces_sample_id") REFERENCES "lab_samples"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_samples_result" FOREIGN KEY ("lab_result_id") REFERENCES "lab_results"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_lab_samples_barcode" ON "lab_samples" ("barcode")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_samples_status_received" ON "lab_samples" ("status", "received_at")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_samples_received" ON "lab_samples" ("received_at")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_samples_patient" ON "lab_samples" ("patient_id")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_samples_ticket" ON "lab_samples" ("queue_ticket_id")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_samples_replaces" ON "lab_samples" ("replaces_sample_id")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_samples_result" ON "lab_samples" ("lab_result_id")`);
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission")
       SELECT r."id", p.code FROM "roles" r CROSS JOIN (VALUES ('SAMPLES_VIEW'), ('SAMPLES_MANAGE')) AS p(code)
       WHERE lower(r."name") = 'administrator'
       ON CONFLICT DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" IN ('SAMPLES_VIEW', 'SAMPLES_MANAGE')`);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" IN ('SAMPLES_VIEW', 'SAMPLES_MANAGE')`);
    await queryRunner.query(`DROP TABLE "lab_samples"`);
    await queryRunner.query(`DROP TABLE "lab_sample_counters"`);
  }
}
