import { MigrationInterface, QueryRunner } from 'typeorm';

/** Day close (spec §4.1): closed days and their confirmed lines. */
export class DayClose1793000200000 implements MigrationInterface {
  name = 'DayClose1793000200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "day_closures" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "date" date NOT NULL,
      "total" numeric(14,2) NOT NULL,
      "payments_count" integer NOT NULL,
      "by_method" jsonb NOT NULL,
      "note" character varying(500),
      "closed_by_id" uuid NOT NULL,
      "closed_at" TIMESTAMP WITH TIME ZONE NOT NULL,
      "snapshot_payment_ids" uuid array NOT NULL DEFAULT '{}',
      "snapshot_tx_ids" uuid array NOT NULL DEFAULT '{}',
      CONSTRAINT "PK_953a52fde86c772a27801cde709" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_day_closures_date" ON "day_closures" ("date")`);
    await queryRunner.query(`CREATE TABLE "day_closure_items" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "closure_id" uuid NOT NULL,
      "payment_id" uuid NOT NULL,
      "payment_item_id" uuid,
      "label" character varying(300) NOT NULL,
      "method" "public"."payment_method" NOT NULL,
      "amount" numeric(14,2) NOT NULL,
      CONSTRAINT "PK_520124f3c3eb809592ec69401f3" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "idx_day_closure_items_closure" ON "day_closure_items" ("closure_id")`);
    await queryRunner.query(`CREATE INDEX "idx_day_closure_items_payment" ON "day_closure_items" ("payment_id")`);

    const fk = (table: string, name: string, column: string, target: string, onDelete: 'CASCADE' | 'RESTRICT') =>
      queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${name}" FOREIGN KEY ("${column}") REFERENCES "${target}"("id") ON DELETE ${onDelete} ON UPDATE NO ACTION`,
      );
    await fk('day_closures', 'FK_32f1e9233878a468ba8529634a0', 'closed_by_id', 'users', 'RESTRICT');
    await fk('day_closure_items', 'FK_49560b7c7931c1660ac7f791505', 'closure_id', 'day_closures', 'CASCADE');
    await fk('day_closure_items', 'FK_ab176f5f302de009ce4c097664a', 'payment_id', 'payments', 'RESTRICT');
    await fk('day_closure_items', 'FK_4a310042ae2610114ced0da8c53', 'payment_item_id', 'payment_items', 'RESTRICT');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "day_closure_items" DROP CONSTRAINT "FK_4a310042ae2610114ced0da8c53"`);
    await queryRunner.query(`ALTER TABLE "day_closure_items" DROP CONSTRAINT "FK_ab176f5f302de009ce4c097664a"`);
    await queryRunner.query(`ALTER TABLE "day_closure_items" DROP CONSTRAINT "FK_49560b7c7931c1660ac7f791505"`);
    await queryRunner.query(`ALTER TABLE "day_closures" DROP CONSTRAINT "FK_32f1e9233878a468ba8529634a0"`);
    await queryRunner.query(`DROP INDEX "public"."idx_day_closure_items_payment"`);
    await queryRunner.query(`DROP INDEX "public"."idx_day_closure_items_closure"`);
    await queryRunner.query(`DROP TABLE "day_closure_items"`);
    await queryRunner.query(`DROP INDEX "public"."uq_day_closures_date"`);
    await queryRunner.query(`DROP TABLE "day_closures"`);
  }
}
