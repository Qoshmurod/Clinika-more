import { MigrationInterface, QueryRunner } from 'typeorm';

/** Idle sign-out: every session (refresh token) keeps the time of its user's last activity. */
export class SessionIdle1793000800000 implements MigrationInterface {
  name = 'SessionIdle1793000800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "refresh_tokens" ADD "last_activity_at" TIMESTAMP WITH TIME ZONE`);
    // Sessions open at deploy time start their idle clock now, so nobody is signed out by the update itself
    await queryRunner.query(`UPDATE "refresh_tokens" SET "last_activity_at" = now() WHERE "revoked_at" IS NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "refresh_tokens" DROP COLUMN "last_activity_at"`);
  }
}
