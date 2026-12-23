import { MigrationInterface, QueryRunner } from 'typeorm';

/** Fiscal receipts of online payments: product codes on services and the receipts the provider reports back. */
export class OnlineFiscalReceipts1793004700000 implements MigrationInterface {
  name = 'OnlineFiscalReceipts1793004700000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "services" ADD COLUMN "fiscal_code" varchar(17), ADD COLUMN "fiscal_package_code" varchar(20)`);
    await queryRunner.query(`
      CREATE TABLE "online_fiscal_receipts" (
        "online_payment_id" uuid NOT NULL,
        "type" varchar(10) NOT NULL,
        "status_code" integer,
        "message" varchar(500),
        "receipt_id" varchar(64),
        "terminal_id" varchar(64),
        "fiscal_sign" varchar(64),
        "url" varchar(1000),
        "fiscal_date" varchar(32),
        "received_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_online_fiscal_receipts" PRIMARY KEY ("online_payment_id", "type"),
        CONSTRAINT "chk_online_fiscal_receipts_type" CHECK ("type" IN ('PERFORM', 'CANCEL')),
        CONSTRAINT "fk_online_fiscal_receipts_payment" FOREIGN KEY ("online_payment_id") REFERENCES "online_payments"("id") ON DELETE RESTRICT
      )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "online_fiscal_receipts"`);
    await queryRunner.query(`ALTER TABLE "services" DROP COLUMN "fiscal_package_code", DROP COLUMN "fiscal_code"`);
  }
}
