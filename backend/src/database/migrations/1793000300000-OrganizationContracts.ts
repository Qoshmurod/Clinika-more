import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Organization contracts (spec §6.1): period, active flag, the contract file (bytea) and the client list
 * (`contract_clients`). Existing contracts stay valid: no period, active, no list (= any patient may pay).
 */
export class OrganizationContracts1793000300000 implements MigrationInterface {
  name = 'OrganizationContracts1793000300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "contracts"
      ADD "start_date" date,
      ADD "end_date" date,
      ADD "is_active" boolean NOT NULL DEFAULT true,
      ADD "file_name" character varying(200),
      ADD "file_mime" character varying(100),
      ADD "file_size" integer,
      ADD "file_data" bytea,
      ADD "clients_file_name" character varying(200),
      ADD "created_by_id" uuid,
      ADD "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`);
    await queryRunner.query(
      `ALTER TABLE "contracts" ADD CONSTRAINT "chk_contracts_period" CHECK ("start_date" IS NULL OR "end_date" IS NULL OR "end_date" >= "start_date")`,
    );
    await queryRunner.query(`CREATE TABLE "contract_clients" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "contract_id" uuid NOT NULL,
      "patient_id" uuid NOT NULL,
      "position" character varying(150),
      "note" character varying(300),
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_contract_clients" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_contract_clients_contract_patient" ON "contract_clients" ("contract_id", "patient_id")`);
    await queryRunner.query(`CREATE INDEX "idx_contract_clients_patient" ON "contract_clients" ("patient_id")`);
    // payments per contract (delete guard, list counts, GET /payments?contractId)
    await queryRunner.query(`CREATE INDEX "idx_payments_contract" ON "payments" ("contract_id")`);

    const fk = (table: string, name: string, column: string, target: string, onDelete: 'CASCADE' | 'SET NULL') =>
      queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${name}" FOREIGN KEY ("${column}") REFERENCES "${target}"("id") ON DELETE ${onDelete} ON UPDATE NO ACTION`,
      );
    await fk('contracts', 'FK_310a75ab7fb103ae6383b7b08d1', 'created_by_id', 'users', 'SET NULL');
    await fk('contract_clients', 'FK_0f796019e7461f79035047240dd', 'contract_id', 'contracts', 'CASCADE');
    await fk('contract_clients', 'FK_28c68909818b95e09a3c9586b9e', 'patient_id', 'patients', 'CASCADE');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "contract_clients"`);
    await queryRunner.query(`DROP INDEX "public"."idx_payments_contract"`);
    await queryRunner.query(`ALTER TABLE "contracts" DROP CONSTRAINT "FK_310a75ab7fb103ae6383b7b08d1"`);
    await queryRunner.query(`ALTER TABLE "contracts" DROP CONSTRAINT "chk_contracts_period"`);
    await queryRunner.query(`ALTER TABLE "contracts"
      DROP COLUMN "updated_at",
      DROP COLUMN "created_by_id",
      DROP COLUMN "clients_file_name",
      DROP COLUMN "file_data",
      DROP COLUMN "file_size",
      DROP COLUMN "file_mime",
      DROP COLUMN "file_name",
      DROP COLUMN "is_active",
      DROP COLUMN "end_date",
      DROP COLUMN "start_date"`);
  }
}
