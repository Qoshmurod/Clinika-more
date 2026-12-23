import { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_CODE = 'LAB_REFERRALS_MANAGE';

/** Samples sent to another laboratory, with a due day and the document that came back. */
export class LabReferrals1793006500000 implements MigrationInterface {
  name = 'LabReferrals1793006500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "lab_referrals" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "number" SERIAL NOT NULL,
        "sample_id" uuid NOT NULL,
        "destination" varchar(200) NOT NULL,
        "request" varchar(500),
        "sent_at" timestamptz NOT NULL,
        "due_on" date NOT NULL,
        "carried_by" varchar(200),
        "sent_by_id" uuid,
        "received_at" timestamptz,
        "received_by_id" uuid,
        "document_number" varchar(100),
        "document_date" date,
        "sample_returned" boolean NOT NULL DEFAULT false,
        "note" varchar(500),
        "cancelled_at" timestamptz,
        "cancel_reason" varchar(500),
        "created_at" timestamptz NOT NULL,
        CONSTRAINT "pk_lab_referrals" PRIMARY KEY ("id"),
        CONSTRAINT "chk_lab_referrals_end" CHECK ("received_at" IS NULL OR "cancelled_at" IS NULL),
        CONSTRAINT "chk_lab_referrals_cancel" CHECK (("cancelled_at" IS NULL) = ("cancel_reason" IS NULL)),
        CONSTRAINT "fk_lab_referrals_sample" FOREIGN KEY ("sample_id") REFERENCES "lab_samples"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_referrals_sent_by" FOREIGN KEY ("sent_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_referrals_received_by" FOREIGN KEY ("received_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_lab_referrals_number" ON "lab_referrals" ("number")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_referrals_sample" ON "lab_referrals" ("sample_id")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_referrals_sent" ON "lab_referrals" ("sent_at")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_referrals_open_due" ON "lab_referrals" ("due_on") WHERE "received_at" IS NULL AND "cancelled_at" IS NULL`);

    await queryRunner.query(`
      CREATE TABLE "lab_referral_tests" (
        "referral_id" uuid NOT NULL,
        "test_id" uuid NOT NULL,
        CONSTRAINT "pk_lab_referral_tests" PRIMARY KEY ("referral_id", "test_id"),
        CONSTRAINT "fk_lab_referral_tests_referral" FOREIGN KEY ("referral_id") REFERENCES "lab_referrals"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_lab_referral_tests_test" FOREIGN KEY ("test_id") REFERENCES "lab_tests"("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`CREATE INDEX "idx_lab_referral_tests_test" ON "lab_referral_tests" ("test_id")`);

    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission") SELECT r.id, $1::varchar FROM "roles" r WHERE lower(r."name") = 'administrator' ON CONFLICT DO NOTHING`,
      [NEW_CODE],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" = $1`, [NEW_CODE]);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" = $1`, [NEW_CODE]);
    await queryRunner.query(`DROP TABLE "lab_referral_tests"`);
    await queryRunner.query(`DROP TABLE "lab_referrals"`);
  }
}
