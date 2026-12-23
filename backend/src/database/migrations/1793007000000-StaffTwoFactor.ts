import { MigrationInterface, QueryRunner } from 'typeorm';

/** Authenticator app as a second sign-in step for staff. Nobody has to use it until an administrator asks for it. */
export class StaffTwoFactor1793007000000 implements MigrationInterface {
  name = 'StaffTwoFactor1793007000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "user_two_factor" (
        "user_id" uuid NOT NULL,
        "secret" varchar(255),
        "enabled_at" timestamptz,
        "last_used_step" integer,
        "pending_secret" varchar(255),
        "pending_at" timestamptz,
        "sessions_ended_at" timestamptz,
        CONSTRAINT "pk_user_two_factor" PRIMARY KEY ("user_id"),
        CONSTRAINT "ck_user_two_factor_enabled" CHECK (("secret" IS NULL) = ("enabled_at" IS NULL)),
        CONSTRAINT "fk_user_two_factor_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`
      CREATE TABLE "user_recovery_codes" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "code_hash" varchar(64) NOT NULL,
        "used_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_user_recovery_codes" PRIMARY KEY ("id"),
        CONSTRAINT "fk_user_recovery_codes_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_user_recovery_codes_hash" ON "user_recovery_codes" ("user_id", "code_hash")`);
    await queryRunner.query(`
      CREATE TABLE "two_factor_requirements" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "account_type" "user_role",
        "role_id" uuid,
        CONSTRAINT "pk_two_factor_requirements" PRIMARY KEY ("id"),
        CONSTRAINT "uq_two_factor_requirements_type" UNIQUE ("account_type"),
        CONSTRAINT "uq_two_factor_requirements_role" UNIQUE ("role_id"),
        CONSTRAINT "ck_two_factor_requirements_one" CHECK (("account_type" IS NULL) <> ("role_id" IS NULL)),
        CONSTRAINT "ck_two_factor_requirements_kiosk" CHECK ("account_type" <> 'KIOSK'),
        CONSTRAINT "fk_two_factor_requirements_role" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE
      )`);
    // A challenge for an authenticator app has no code of its own to store
    await queryRunner.query(`ALTER TABLE "login_challenges" ADD COLUMN "method" varchar(10) NOT NULL DEFAULT 'TELEGRAM'`);
    await queryRunner.query(`ALTER TABLE "login_challenges" ALTER COLUMN "code_hash" DROP NOT NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "login_challenges" WHERE "code_hash" IS NULL`);
    await queryRunner.query(`ALTER TABLE "login_challenges" ALTER COLUMN "code_hash" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "login_challenges" DROP COLUMN "method"`);
    await queryRunner.query(`DROP TABLE "two_factor_requirements"`);
    await queryRunner.query(`DROP TABLE "user_recovery_codes"`);
    await queryRunner.query(`DROP TABLE "user_two_factor"`);
  }
}
