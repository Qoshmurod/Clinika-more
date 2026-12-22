import { MigrationInterface, QueryRunner } from 'typeorm';

/** Removes the per-payment receipt validity column: validity is one system-wide setting (receiptValidityDays). */
export class DropPaymentValidUntil1793001100000 implements MigrationInterface {
  name = 'DropPaymentValidUntil1793001100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN IF EXISTS "valid_until"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "valid_until" date`);
  }
}
