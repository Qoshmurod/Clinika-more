import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Organization contract documents: the organization's requisites (`contract_requisites`) and the money it paid
 * (`contract_settlements`). New tables only; acts, invoices and reconciliation acts are computed from payments.
 */
export class ContractDocuments1793003200000 implements MigrationInterface {
  name = 'ContractDocuments1793003200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "contract_requisites" (
        "contract_id" uuid NOT NULL,
        "tax_id" varchar(20),
        "address" varchar(300),
        "bank_name" varchar(200),
        "bank_account" varchar(40),
        "bank_mfo" varchar(10),
        "director_name" varchar(150),
        "accountant_name" varchar(150),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_contract_requisites" PRIMARY KEY ("contract_id"),
        CONSTRAINT "fk_contract_requisites_contract" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`
      CREATE TABLE "contract_settlements" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "contract_id" uuid NOT NULL,
        "paid_on" date NOT NULL,
        "amount" numeric(14,2) NOT NULL,
        "document_number" varchar(50),
        "note" varchar(500),
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_contract_settlements" PRIMARY KEY ("id"),
        CONSTRAINT "chk_contract_settlements_amount" CHECK ("amount" > 0),
        CONSTRAINT "fk_contract_settlements_contract" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_contract_settlements_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_contract_settlements_contract_day" ON "contract_settlements" ("contract_id", "paid_on")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "contract_settlements"`);
    await queryRunner.query(`DROP TABLE "contract_requisites"`);
  }
}
