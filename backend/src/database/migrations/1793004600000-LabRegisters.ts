import { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_CODES = ['LAB_FINDINGS_MANAGE', 'LAB_JOURNALS_VIEW'];

/**
 * Positive findings with their notifications, and the laboratory's own registration journals.
 * What counts as positive is marked by the laboratory in its catalogs: nothing is positive until then.
 */
export class LabRegisters1793004600000 implements MigrationInterface {
  name = 'LabRegisters1793004600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "lab_tests" ADD "positive_answers" jsonb NOT NULL DEFAULT '[]'::jsonb`);
    await queryRunner.query(`ALTER TABLE "lab_organisms" ADD "is_reportable" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "lab_report_values" ADD "is_positive" boolean NOT NULL DEFAULT false`);

    await queryRunner.query(`
      CREATE TABLE "lab_findings" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "lab_report_id" uuid,
        "test_protocol_id" uuid,
        "patient_id" uuid,
        "sample_id" uuid,
        "title" varchar(255) NOT NULL,
        "items" jsonb NOT NULL,
        "is_preliminary" boolean NOT NULL DEFAULT false,
        "found_at" timestamptz NOT NULL,
        "changed_at" timestamptz NOT NULL,
        "not_required_at" timestamptz,
        "not_required_by_id" uuid,
        "not_required_reason" varchar(500),
        "withdrawn_at" timestamptz,
        "withdraw_reason" varchar(500),
        CONSTRAINT "pk_lab_findings" PRIMARY KEY ("id"),
        CONSTRAINT "chk_lab_findings_subject" CHECK (("patient_id" IS NULL) <> ("sample_id" IS NULL)),
        CONSTRAINT "chk_lab_findings_not_required" CHECK (("not_required_at" IS NULL) = ("not_required_reason" IS NULL)),
        CONSTRAINT "fk_lab_findings_report" FOREIGN KEY ("lab_report_id") REFERENCES "lab_reports"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_findings_protocol" FOREIGN KEY ("test_protocol_id") REFERENCES "test_protocols"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_findings_patient" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_findings_sample" FOREIGN KEY ("sample_id") REFERENCES "lab_samples"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_findings_not_required_by" FOREIGN KEY ("not_required_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_lab_findings_report" ON "lab_findings" ("lab_report_id")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_lab_findings_protocol" ON "lab_findings" ("test_protocol_id")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_findings_found" ON "lab_findings" ("found_at")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_findings_patient" ON "lab_findings" ("patient_id")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_findings_sample" ON "lab_findings" ("sample_id")`);

    await queryRunner.query(`
      CREATE TABLE "lab_finding_notifications" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "finding_id" uuid NOT NULL,
        "recipient" varchar(200) NOT NULL,
        "channel" varchar(100),
        "reference" varchar(100),
        "note" varchar(500),
        "notified_at" timestamptz NOT NULL,
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_lab_finding_notifications" PRIMARY KEY ("id"),
        CONSTRAINT "fk_lab_finding_notifications_finding" FOREIGN KEY ("finding_id") REFERENCES "lab_findings"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_lab_finding_notifications_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_lab_finding_notifications_finding" ON "lab_finding_notifications" ("finding_id")`);

    await queryRunner.query(`
      CREATE TABLE "lab_journals" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" varchar(200) NOT NULL,
        "source" varchar(10) NOT NULL DEFAULT 'ALL',
        "service_ids" uuid[] NOT NULL DEFAULT '{}',
        "columns" jsonb NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_lab_journals" PRIMARY KEY ("id"),
        CONSTRAINT "chk_lab_journals_source" CHECK ("source" IN ('ALL', 'PATIENT', 'SITE'))
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_lab_journals_name" ON "lab_journals" (lower("name"))`);

    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission")
       SELECT r.id, c.code FROM "roles" r CROSS JOIN unnest($1::varchar[]) AS c(code) WHERE lower(r."name") = 'administrator'
       ON CONFLICT DO NOTHING`,
      [NEW_CODES],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" = ANY($1::varchar[])`, [NEW_CODES]);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" = ANY($1::varchar[])`, [NEW_CODES]);
    for (const table of ['lab_journals', 'lab_finding_notifications', 'lab_findings']) await queryRunner.query(`DROP TABLE "${table}"`);
    await queryRunner.query(`ALTER TABLE "lab_report_values" DROP COLUMN "is_positive"`);
    await queryRunner.query(`ALTER TABLE "lab_organisms" DROP COLUMN "is_reportable"`);
    await queryRunner.query(`ALTER TABLE "lab_tests" DROP COLUMN "positive_answers"`);
  }
}
