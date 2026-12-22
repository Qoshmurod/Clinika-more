import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lab results (file in `file_data`, bytea), Telegram bot chats and the result → chat deliveries; the
 * `departments.issues_results` flag (laboratory and ultrasound on); the LAB_RESULTS_* codes for the preset
 * "Administrator" role; the BOT_ACCESS audit action.
 */
export class LabResultsTelegram1793002600000 implements MigrationInterface {
  name = 'LabResultsTelegram1793002600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "telegram_chats" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "telegram_user_id" bigint NOT NULL,
      "chat_id" bigint NOT NULL,
      "username" character varying(64),
      "language" character varying(5),
      "phone" character varying(32),
      "phone_tail" character varying(9),
      "verified_at" TIMESTAMP WITH TIME ZONE,
      "is_active" boolean NOT NULL DEFAULT true,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "last_seen_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_a155a5e9c395c45903bb15d4931" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_telegram_chats_user" ON "telegram_chats" ("telegram_user_id")`);
    await queryRunner.query(`CREATE INDEX "idx_telegram_chats_phone_tail" ON "telegram_chats" ("phone_tail")`);

    await queryRunner.query(`CREATE TABLE "lab_results" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "patient_id" uuid NOT NULL,
      "queue_ticket_id" uuid,
      "title" character varying(200) NOT NULL,
      "note" character varying(500),
      "file_name" character varying(200) NOT NULL,
      "file_mime" character varying(100) NOT NULL,
      "file_size" integer NOT NULL,
      "file_data" bytea NOT NULL,
      "created_by_id" uuid,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_4f1c5b3b5813c98fb531e5db738" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "idx_lab_results_ticket" ON "lab_results" ("queue_ticket_id")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_results_patient_created" ON "lab_results" ("patient_id", "created_at")`);

    await queryRunner.query(`CREATE TABLE "lab_result_deliveries" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "lab_result_id" uuid NOT NULL,
      "telegram_chat_id" uuid NOT NULL,
      "message_ids" integer array NOT NULL DEFAULT '{}',
      "sent_at" TIMESTAMP WITH TIME ZONE,
      "error" character varying(500),
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_a4c823da570667921571af9b9ae" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "idx_lab_result_deliveries_chat" ON "lab_result_deliveries" ("telegram_chat_id")`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_lab_result_deliveries_pair" ON "lab_result_deliveries" ("lab_result_id", "telegram_chat_id")`,
    );

    const fk = (table: string, name: string, column: string, target: string, onDelete: string) =>
      queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${name}" FOREIGN KEY ("${column}") REFERENCES "${target}"("id") ON DELETE ${onDelete} ON UPDATE NO ACTION`,
      );
    await fk('lab_results', 'FK_49a9dc0a684b85310c503ebde84', 'patient_id', 'patients', 'RESTRICT');
    await fk('lab_results', 'FK_5acbc97faa292cb9d6d2e8bea93', 'queue_ticket_id', 'queue_tickets', 'RESTRICT');
    await fk('lab_results', 'FK_eb76c5176da2ac37d161c3152f0', 'created_by_id', 'users', 'SET NULL');
    await fk('lab_result_deliveries', 'FK_1d828ec1f9c71a5c945abbc0876', 'lab_result_id', 'lab_results', 'CASCADE');
    await fk('lab_result_deliveries', 'FK_e17c9b3d570b389b596be10fe61', 'telegram_chat_id', 'telegram_chats', 'CASCADE');

    await queryRunner.query(`ALTER TABLE "departments" ADD "issues_results" boolean NOT NULL DEFAULT false`);
    // Seeded laboratory and ultrasound departments; the admin changes the flag on the Departments page.
    await queryRunner.query(`UPDATE "departments" SET "issues_results" = true WHERE "code" IN ('LAB', 'UZI')`);

    // Allowed inside the migration transaction on PostgreSQL 12+ (the new value is not used in it).
    await queryRunner.query(`ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS 'BOT_ACCESS'`);

    // "Administrator" means "every permission": give it the new codes too (a renamed / deleted preset is left alone).
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission")
       SELECT r."id", p.code FROM "roles" r CROSS JOIN (VALUES ('LAB_RESULTS_VIEW'), ('LAB_RESULTS_MANAGE')) AS p(code)
       WHERE lower(r."name") = 'administrator'
       ON CONFLICT DO NOTHING`,
    );
  }

  /** The BOT_ACCESS enum value stays: PostgreSQL cannot drop an enum value that audit rows may still use. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" IN ('LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE')`);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" IN ('LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE')`);
    await queryRunner.query(`ALTER TABLE "departments" DROP COLUMN "issues_results"`);
    await queryRunner.query(`DROP TABLE "lab_result_deliveries"`);
    await queryRunner.query(`DROP TABLE "lab_results"`);
    await queryRunner.query(`DROP TABLE "telegram_chats"`);
  }
}
