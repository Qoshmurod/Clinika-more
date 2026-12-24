import { MigrationInterface, QueryRunner } from 'typeorm';

/** Staff Telegram bot: which Telegram account belongs to which employee. */
export class StaffBot1793007200000 implements MigrationInterface {
  name = 'StaffBot1793007200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "staff_telegram_links" (
        "user_id" uuid NOT NULL,
        "telegram_user_id" bigint NOT NULL,
        "chat_id" bigint NOT NULL,
        "username" varchar(64),
        "language" varchar(5) NOT NULL DEFAULT 'uz',
        "notify" boolean NOT NULL DEFAULT true,
        "last_report_on" date,
        "linked_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_staff_telegram_links" PRIMARY KEY ("user_id"),
        CONSTRAINT "fk_staff_telegram_links_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_staff_telegram_links_telegram" ON "staff_telegram_links" ("telegram_user_id")`);
    await queryRunner.query(`
      CREATE TABLE "staff_telegram_codes" (
        "user_id" uuid NOT NULL,
        "code_hash" varchar(64) NOT NULL,
        "expires_at" timestamptz NOT NULL,
        CONSTRAINT "pk_staff_telegram_codes" PRIMARY KEY ("user_id"),
        CONSTRAINT "fk_staff_telegram_codes_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_staff_telegram_codes_hash" ON "staff_telegram_codes" ("code_hash")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "staff_telegram_codes"`);
    await queryRunner.query(`DROP TABLE "staff_telegram_links"`);
  }
}
