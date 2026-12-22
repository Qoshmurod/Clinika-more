import { MigrationInterface, QueryRunner } from 'typeorm';

/** TRANSFER payment method + payment edit / soft delete columns (spec §5.1, §5.2). */
export class PaymentTransferAndEdits1793000100000 implements MigrationInterface {
  name = 'PaymentTransferAndEdits1793000100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Not used in this transaction (PostgreSQL forbids using an enum value added in the same one)
    await queryRunner.query(`ALTER TYPE "public"."payment_method" ADD VALUE IF NOT EXISTS 'TRANSFER'`);

    await queryRunner.query(`ALTER TABLE "payments" ADD "edited_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "payments" ADD "edited_by_id" uuid`);
    await queryRunner.query(`ALTER TABLE "payments" ADD "edit_reason" character varying(500)`);
    await queryRunner.query(`ALTER TABLE "payments" ADD "deleted_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "payments" ADD "deleted_by_id" uuid`);
    await queryRunner.query(`ALTER TABLE "payments" ADD "delete_reason" character varying(500)`);
    await queryRunner.query(`CREATE INDEX "idx_payments_deleted_at" ON "payments" ("deleted_at")`);
    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "FK_d68e26f7b60b5cd1202456c0eff" FOREIGN KEY ("edited_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "FK_ba8f762bf20929bbcd334dafbc5" FOREIGN KEY ("deleted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "payments" DROP CONSTRAINT "FK_ba8f762bf20929bbcd334dafbc5"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP CONSTRAINT "FK_d68e26f7b60b5cd1202456c0eff"`);
    await queryRunner.query(`DROP INDEX "public"."idx_payments_deleted_at"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN "delete_reason"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN "deleted_by_id"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN "deleted_at"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN "edit_reason"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN "edited_by_id"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN "edited_at"`);
    // TRANSFER stays: PostgreSQL cannot drop an enum value (rows using it would have to be rewritten first).
  }
}
