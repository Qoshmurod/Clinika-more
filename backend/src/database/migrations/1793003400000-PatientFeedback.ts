import { MigrationInterface, QueryRunner } from 'typeorm';

/** Patient ratings collected by the lab results bot. New table only; FEEDBACK_VIEW goes to the Administrator role. */
export class PatientFeedback1793003400000 implements MigrationInterface {
  name = 'PatientFeedback1793003400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "patient_feedback" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "lab_result_id" uuid,
        "result_title" varchar(200),
        "patient_id" uuid,
        "telegram_chat_id" uuid,
        "rating" smallint,
        "comment" varchar(1000),
        "asked_at" timestamptz NOT NULL,
        "rated_at" timestamptz,
        "commented_at" timestamptz,
        CONSTRAINT "pk_patient_feedback" PRIMARY KEY ("id"),
        CONSTRAINT "uq_patient_feedback_result_chat" UNIQUE ("lab_result_id", "telegram_chat_id"),
        CONSTRAINT "chk_patient_feedback_rating" CHECK ("rating" IS NULL OR "rating" BETWEEN 1 AND 5),
        CONSTRAINT "fk_patient_feedback_result" FOREIGN KEY ("lab_result_id") REFERENCES "lab_results"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_patient_feedback_patient" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_patient_feedback_chat" FOREIGN KEY ("telegram_chat_id") REFERENCES "telegram_chats"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_patient_feedback_chat_asked" ON "patient_feedback" ("telegram_chat_id", "asked_at")`);
    await queryRunner.query(`CREATE INDEX "idx_patient_feedback_rated" ON "patient_feedback" ("rated_at")`);
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission")
       SELECT r."id", 'FEEDBACK_VIEW' FROM "roles" r WHERE lower(r."name") = 'administrator'
       ON CONFLICT DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" = 'FEEDBACK_VIEW'`);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" = 'FEEDBACK_VIEW'`);
    await queryRunner.query(`DROP TABLE "patient_feedback"`);
  }
}
