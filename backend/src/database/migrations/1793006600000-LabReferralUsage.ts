import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tests another laboratory does take no reagents here, unless they were also done here. Samples sent before this change
 * are kept as "also done here", so their days count as they were deducted.
 */
export class LabReferralUsage1793006600000 implements MigrationInterface {
  name = 'LabReferralUsage1793006600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "lab_referrals" ADD COLUMN "done_here" boolean NOT NULL DEFAULT true`);
    await queryRunner.query(`ALTER TABLE "lab_referrals" ALTER COLUMN "done_here" SET DEFAULT false`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "lab_referrals" DROP COLUMN "done_here"`);
  }
}
