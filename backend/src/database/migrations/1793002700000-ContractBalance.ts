import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Organization contract amount (null = no limit, the old behaviour), the alert threshold in percent and the last alert
 * level sent (0 none, 1 running low, 2 used up). Existing contracts keep no amount, so nothing changes for them.
 */
export class ContractBalance1793002700000 implements MigrationInterface {
  name = 'ContractBalance1793002700000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "amount_limit" numeric(14,2)`);
    await queryRunner.query(`ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "alert_percent" smallint NOT NULL DEFAULT 80`);
    await queryRunner.query(`ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "alert_level" smallint NOT NULL DEFAULT 0`);
    await queryRunner.query(`ALTER TABLE "contracts" DROP CONSTRAINT IF EXISTS "chk_contracts_balance"`);
    await queryRunner.query(
      `ALTER TABLE "contracts" ADD CONSTRAINT "chk_contracts_balance" CHECK (("amount_limit" IS NULL OR "amount_limit" >= 0) AND "alert_percent" BETWEEN 1 AND 99 AND "alert_level" BETWEEN 0 AND 2)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "contracts" DROP CONSTRAINT IF EXISTS "chk_contracts_balance"`);
    await queryRunner.query(`ALTER TABLE "contracts" DROP COLUMN IF EXISTS "alert_level"`);
    await queryRunner.query(`ALTER TABLE "contracts" DROP COLUMN IF EXISTS "alert_percent"`);
    await queryRunner.query(`ALTER TABLE "contracts" DROP COLUMN IF EXISTS "amount_limit"`);
  }
}
