import { MigrationInterface, QueryRunner } from 'typeorm';

/** Measured amounts (m2 / m3 / ochko) keep 3 decimals instead of 2. */
export class MeasureScale1793002300000 implements MigrationInterface {
  name = 'MeasureScale1793002300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "payment_items" ALTER COLUMN "measure" TYPE numeric(14,3)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "payment_items" ALTER COLUMN "measure" TYPE numeric(12,2)`);
  }
}
