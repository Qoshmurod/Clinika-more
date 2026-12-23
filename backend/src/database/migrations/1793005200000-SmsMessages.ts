import { MigrationInterface, QueryRunner } from 'typeorm';

/** Outgoing SMS: a queue the worker sends from, and the record of what each patient was sent. */
export class SmsMessages1793005200000 implements MigrationInterface {
  name = 'SmsMessages1793005200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "sms_messages" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "kind" varchar(30) NOT NULL,
        "dedupe_key" varchar(100) NOT NULL,
        "patient_id" uuid,
        "lab_result_id" uuid,
        "appointment_id" uuid,
        "status" varchar(10) NOT NULL DEFAULT 'QUEUED',
        "phone" varchar(15),
        "text" varchar(500),
        "is_test" boolean NOT NULL DEFAULT false,
        "send_after" timestamptz NOT NULL,
        "expires_at" timestamptz NOT NULL,
        "attempts" smallint NOT NULL DEFAULT 0,
        "provider_id" varchar(64),
        "provider_status" varchar(30),
        "error" varchar(300),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "sent_at" timestamptz,
        "checked_at" timestamptz,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_sms_messages" PRIMARY KEY ("id"),
        CONSTRAINT "uq_sms_messages_dedupe" UNIQUE ("dedupe_key"),
        CONSTRAINT "chk_sms_messages_status" CHECK ("status" IN ('QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'FAILED', 'CANCELLED')),
        CONSTRAINT "fk_sms_messages_patient" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_sms_messages_lab_result" FOREIGN KEY ("lab_result_id") REFERENCES "lab_results"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_sms_messages_appointment" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_sms_messages_open" ON "sms_messages" ("status", "send_after") WHERE "status" IN ('QUEUED', 'SENDING', 'SENT')`);
    await queryRunner.query(`CREATE INDEX "idx_sms_messages_patient" ON "sms_messages" ("patient_id")`);
    await queryRunner.query(`CREATE INDEX "idx_sms_messages_lab_result" ON "sms_messages" ("lab_result_id")`);
    await queryRunner.query(`CREATE INDEX "idx_sms_messages_appointment" ON "sms_messages" ("appointment_id")`);
    await queryRunner.query(`CREATE INDEX "idx_sms_messages_created" ON "sms_messages" ("created_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "sms_messages"`);
  }
}
