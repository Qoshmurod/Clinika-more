import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Reagent batches with expiry dates (consumed first-expired-first-out) and the batch an expiry write-off is for.
 * Existing stock stays "untracked" (in no lot); nothing is backfilled.
 */
export class ReagentLots1793003700000 implements MigrationInterface {
  name = 'ReagentLots1793003700000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "reagent_lots" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "reagent_id" uuid NOT NULL,
        "lot_number" varchar(60),
        "expires_on" date NOT NULL,
        "received_qty" numeric(14,3) NOT NULL,
        "remaining_qty" numeric(14,3) NOT NULL,
        "movement_id" uuid,
        "alert_level" smallint NOT NULL DEFAULT 0,
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_reagent_lots" PRIMARY KEY ("id"),
        CONSTRAINT "chk_reagent_lots_qty" CHECK ("received_qty" > 0 AND "remaining_qty" >= 0 AND "remaining_qty" <= "received_qty"),
        CONSTRAINT "fk_reagent_lots_reagent" FOREIGN KEY ("reagent_id") REFERENCES "reagents"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_reagent_lots_movement" FOREIGN KEY ("movement_id") REFERENCES "reagent_movements"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_reagent_lots_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_reagent_lots_reagent_expiry" ON "reagent_lots" ("reagent_id", "expires_on")`);
    await queryRunner.query(`CREATE INDEX "idx_reagent_lots_open_expiry" ON "reagent_lots" ("expires_on") WHERE "remaining_qty" > 0`);
    await queryRunner.query(`CREATE INDEX "idx_reagent_lots_movement" ON "reagent_lots" ("movement_id")`);
    await queryRunner.query(`ALTER TABLE "reagent_writeoffs" ADD "lot_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "reagent_writeoffs" ADD CONSTRAINT "fk_reagent_writeoffs_lot" FOREIGN KEY ("lot_id") REFERENCES "reagent_lots"("id") ON DELETE SET NULL`,
    );
    await queryRunner.query(`CREATE INDEX "idx_reagent_writeoffs_lot" ON "reagent_writeoffs" ("lot_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_reagent_writeoffs_lot"`);
    await queryRunner.query(`ALTER TABLE "reagent_writeoffs" DROP CONSTRAINT IF EXISTS "fk_reagent_writeoffs_lot"`);
    await queryRunner.query(`ALTER TABLE "reagent_writeoffs" DROP COLUMN IF EXISTS "lot_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "reagent_lots"`);
  }
}
