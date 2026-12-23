import { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_CODE = 'LAB_CRITICAL_ACKNOWLEDGE';

/** Critical results: who was told and who acknowledged. The limits are the ones the laboratory enters in its test catalog. */
export class LabCriticalAlerts1793006100000 implements MigrationInterface {
  name = 'LabCriticalAlerts1793006100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "lab_critical_alerts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "lab_report_id" uuid,
        "patient_id" uuid NOT NULL,
        "title" varchar(255) NOT NULL,
        "items" jsonb NOT NULL,
        "raised_at" timestamptz NOT NULL,
        "changed_at" timestamptz NOT NULL,
        "entered_by_id" uuid,
        "withdrawn_at" timestamptz,
        "withdraw_reason" varchar(500),
        CONSTRAINT "pk_lab_critical_alerts" PRIMARY KEY ("id"),
        CONSTRAINT "fk_lab_critical_alerts_report" FOREIGN KEY ("lab_report_id") REFERENCES "lab_reports"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_critical_alerts_patient" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_critical_alerts_entered_by" FOREIGN KEY ("entered_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_lab_critical_alerts_report" ON "lab_critical_alerts" ("lab_report_id")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_critical_alerts_raised" ON "lab_critical_alerts" ("raised_at")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_critical_alerts_patient" ON "lab_critical_alerts" ("patient_id")`);

    await queryRunner.query(`
      CREATE TABLE "lab_critical_events" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "alert_id" uuid NOT NULL,
        "kind" varchar(20) NOT NULL,
        "recipient" varchar(200),
        "channel" varchar(100),
        "note" varchar(500),
        "happened_at" timestamptz NOT NULL,
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL,
        CONSTRAINT "pk_lab_critical_events" PRIMARY KEY ("id"),
        CONSTRAINT "chk_lab_critical_events_kind" CHECK ("kind" IN ('TELEGRAM', 'INFORMED', 'ACKNOWLEDGED')),
        CONSTRAINT "chk_lab_critical_events_recipient" CHECK ("kind" <> 'INFORMED' OR "recipient" IS NOT NULL),
        CONSTRAINT "fk_lab_critical_events_alert" FOREIGN KEY ("alert_id") REFERENCES "lab_critical_alerts"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_lab_critical_events_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_lab_critical_events_alert" ON "lab_critical_events" ("alert_id")`);

    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission") SELECT r.id, $1::varchar FROM "roles" r WHERE lower(r."name") = 'administrator' ON CONFLICT DO NOTHING`,
      [NEW_CODE],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" = $1`, [NEW_CODE]);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" = $1`, [NEW_CODE]);
    await queryRunner.query(`DROP TABLE "lab_critical_events"`);
    await queryRunner.query(`DROP TABLE "lab_critical_alerts"`);
  }
}
