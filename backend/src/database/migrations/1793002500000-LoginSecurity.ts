import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Login protection: Telegram login codes for the super admin (only a hash of each code is stored) and an index that
 * makes the lockout check (recent failures of one login) cheap. Existing data is not touched.
 */
export class LoginSecurity1793002500000 implements MigrationInterface {
  name = 'LoginSecurity1793002500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "login_challenges" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "code_hash" varchar(64) NOT NULL,
        "expires_at" timestamptz NOT NULL,
        "attempts" integer NOT NULL DEFAULT 0,
        "used_at" timestamptz,
        "ip" varchar(64),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_login_challenges" PRIMARY KEY ("id"),
        CONSTRAINT "fk_login_challenges_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_login_challenges_user" ON "login_challenges" ("user_id")`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_login_history_attempt_login_at" ON "login_history" ("login_attempt", "login_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_login_history_attempt_login_at"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "login_challenges"`);
  }
}
