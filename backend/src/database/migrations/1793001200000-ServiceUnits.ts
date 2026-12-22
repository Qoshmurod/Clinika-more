import { MigrationInterface, QueryRunner } from 'typeorm';

/** Per-service price unit (DONA default / M2 / OCHKO) + measured amount snapshot on payment items. Additive only. */
export class ServiceUnits1793001200000 implements MigrationInterface {
  name = 'ServiceUnits1793001200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "services" ADD COLUMN IF NOT EXISTS "unit" varchar(10) NOT NULL DEFAULT 'DONA'`);
    await queryRunner.query(`ALTER TABLE "payment_items" ADD COLUMN IF NOT EXISTS "unit" varchar(10)`);
    await queryRunner.query(`ALTER TABLE "payment_items" ADD COLUMN IF NOT EXISTS "measure" numeric(12,2)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "payment_items" DROP COLUMN IF EXISTS "measure"`);
    await queryRunner.query(`ALTER TABLE "payment_items" DROP COLUMN IF EXISTS "unit"`);
    await queryRunner.query(`ALTER TABLE "services" DROP COLUMN IF EXISTS "unit"`);
  }
}
