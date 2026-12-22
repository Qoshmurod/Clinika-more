import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Price per unit on a receipt (kirim), so the yearly and monthly balance can show sums like the labs' workbooks.
 * Older receipts stay without a price; nothing is backfilled.
 */
export class ReagentPrices1793003800000 implements MigrationInterface {
  name = 'ReagentPrices1793003800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "reagent_movements" ADD "unit_price" numeric(16,2)`);
    await queryRunner.query(
      `ALTER TABLE "reagent_movements" ADD CONSTRAINT "chk_reagent_movements_unit_price" CHECK ("unit_price" IS NULL OR ("unit_price" >= 0 AND "type" = 'IN'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "reagent_movements" DROP CONSTRAINT "chk_reagent_movements_unit_price"`);
    await queryRunner.query(`ALTER TABLE "reagent_movements" DROP COLUMN "unit_price"`);
  }
}
