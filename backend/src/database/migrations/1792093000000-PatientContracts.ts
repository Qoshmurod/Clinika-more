import { MigrationInterface, QueryRunner } from 'typeorm';

export class PatientContracts1792093000000 implements MigrationInterface {
  name = 'PatientContracts1792093000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."patient_contract_status" AS ENUM('DRAFT', 'ACTIVE', 'COMPLETED', 'CANCELLED')`);
    await queryRunner.query(`CREATE TYPE "public"."contract_payment_status" AS ENUM('UNPAID', 'PARTIAL', 'PAID')`);
    await queryRunner.query(`CREATE TABLE "patient_contracts" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "contract_number" character varying(20) NOT NULL,
      "patient_id" uuid NOT NULL,
      "diagnosis" text NOT NULL,
      "status" "public"."patient_contract_status" NOT NULL DEFAULT 'DRAFT',
      "total_amount" numeric(14,2) NOT NULL DEFAULT '0',
      "paid_amount" numeric(14,2) NOT NULL DEFAULT '0',
      "payment_status" "public"."contract_payment_status" NOT NULL DEFAULT 'UNPAID',
      "allow_credit" boolean NOT NULL DEFAULT false,
      "payer_contract_id" uuid,
      "valid_until" date,
      "payment_terms" text,
      "verification_token" character varying(64) NOT NULL,
      "cancel_reason" character varying(500),
      "activated_at" TIMESTAMP WITH TIME ZONE,
      "completed_at" TIMESTAMP WITH TIME ZONE,
      "cancelled_at" TIMESTAMP WITH TIME ZONE,
      "created_by_id" uuid,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_patient_contracts" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_patient_contracts_number" ON "patient_contracts" ("contract_number")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_patient_contracts_token" ON "patient_contracts" ("verification_token")`);
    await queryRunner.query(`CREATE INDEX "idx_patient_contracts_patient" ON "patient_contracts" ("patient_id")`);
    await queryRunner.query(`CREATE INDEX "idx_patient_contracts_status" ON "patient_contracts" ("status")`);
    await queryRunner.query(`CREATE INDEX "idx_patient_contracts_created_at" ON "patient_contracts" ("created_at")`);
    await queryRunner.query(
      `ALTER TABLE "patient_contracts" ADD CONSTRAINT "chk_patient_contracts_amounts" CHECK ("total_amount" >= 0 AND "paid_amount" >= 0)`,
    );

    await queryRunner.query(`CREATE TABLE "patient_contract_items" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "contract_id" uuid NOT NULL,
      "service_id" uuid NOT NULL,
      "doctor_id" uuid,
      "service_name" character varying(200) NOT NULL,
      "service_code" character varying(30) NOT NULL,
      "quantity" integer NOT NULL,
      "catalog_price" numeric(14,2) NOT NULL,
      "price_at_moment" numeric(14,2) NOT NULL,
      "used_quantity" integer NOT NULL DEFAULT '0',
      "payment_item_id" uuid,
      CONSTRAINT "PK_patient_contract_items" PRIMARY KEY ("id"))`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_patient_contract_items_service" ON "patient_contract_items" ("contract_id", "service_id")`,
    );
    await queryRunner.query(`ALTER TABLE "patient_contract_items" ADD CONSTRAINT "chk_patient_contract_items" CHECK (
      "quantity" >= 1 AND "used_quantity" >= 0 AND "used_quantity" <= "quantity" AND "price_at_moment" >= 0 AND "price_at_moment" <= "catalog_price")`);

    await queryRunner.query(`CREATE TABLE "patient_contract_counters" (
      "year" integer NOT NULL,
      "last_number" integer NOT NULL DEFAULT '0',
      CONSTRAINT "PK_patient_contract_counters" PRIMARY KEY ("year"))`);

    await queryRunner.query(`CREATE TABLE "patient_contract_usages" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "contract_id" uuid NOT NULL,
      "idempotency_key" character varying(64) NOT NULL,
      "created_by_id" uuid,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_patient_contract_usages" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_patient_contract_usages_key" ON "patient_contract_usages" ("idempotency_key")`);
    await queryRunner.query(`CREATE INDEX "idx_patient_contract_usages_contract" ON "patient_contract_usages" ("contract_id")`);

    await queryRunner.query(`ALTER TABLE "payments" ADD "patient_contract_id" uuid`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_payments_patient_contract" ON "payments" ("patient_contract_id")`);
    await queryRunner.query(`ALTER TABLE "queue_tickets" ADD "contract_usage_id" uuid`);
    await queryRunner.query(`CREATE INDEX "idx_queue_tickets_contract_usage" ON "queue_tickets" ("contract_usage_id")`);
    await queryRunner.query(`ALTER TABLE "queue_ticket_services" ADD "contract_item_id" uuid`);
    await queryRunner.query(`CREATE INDEX "idx_queue_ticket_services_contract_item" ON "queue_ticket_services" ("contract_item_id")`);

    const fk = (table: string, name: string, column: string, target: string, onDelete: 'RESTRICT' | 'CASCADE' | 'SET NULL') =>
      queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${name}" FOREIGN KEY ("${column}") REFERENCES "${target}"("id") ON DELETE ${onDelete} ON UPDATE NO ACTION`,
      );
    await fk('patient_contracts', 'FK_e0959b1e9a60c35453c476be79b', 'patient_id', 'patients', 'RESTRICT');
    await fk('patient_contracts', 'FK_3cb7ccd7c7240b3b192c924e87b', 'payer_contract_id', 'contracts', 'RESTRICT');
    await fk('patient_contracts', 'FK_5bb6387af7d88dc4678e10e3ac1', 'created_by_id', 'users', 'SET NULL');
    await fk('patient_contract_items', 'FK_8e8e7e474c1ec4cb308922acb4b', 'contract_id', 'patient_contracts', 'CASCADE');
    await fk('patient_contract_items', 'FK_b0000c683f52e0fb03292e96038', 'service_id', 'services', 'RESTRICT');
    await fk('patient_contract_items', 'FK_71680e528762842f884b909fe41', 'doctor_id', 'doctors', 'SET NULL');
    await fk('patient_contract_items', 'FK_eed86525738fe55ba85b8e15343', 'payment_item_id', 'payment_items', 'RESTRICT');
    await fk('patient_contract_usages', 'FK_e7d43abbbc31c68201e2f0878da', 'contract_id', 'patient_contracts', 'RESTRICT');
    await fk('patient_contract_usages', 'FK_6408aac9b2028b41a2ca0cc79c3', 'created_by_id', 'users', 'SET NULL');
    await fk('payments', 'FK_eeb95e41db7276d1aa8808f7abc', 'patient_contract_id', 'patient_contracts', 'RESTRICT');
    await fk('queue_tickets', 'FK_9e408c9397652bbf4b57b9b4182', 'contract_usage_id', 'patient_contract_usages', 'RESTRICT');
    await fk('queue_ticket_services', 'FK_ad01d9f4f9147d2303af9146983', 'contract_item_id', 'patient_contract_items', 'RESTRICT');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "queue_ticket_services" DROP CONSTRAINT "FK_ad01d9f4f9147d2303af9146983"`);
    await queryRunner.query(`ALTER TABLE "queue_tickets" DROP CONSTRAINT "FK_9e408c9397652bbf4b57b9b4182"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP CONSTRAINT "FK_eeb95e41db7276d1aa8808f7abc"`);
    await queryRunner.query(`DROP INDEX "public"."idx_queue_ticket_services_contract_item"`);
    await queryRunner.query(`ALTER TABLE "queue_ticket_services" DROP COLUMN "contract_item_id"`);
    await queryRunner.query(`DROP INDEX "public"."idx_queue_tickets_contract_usage"`);
    await queryRunner.query(`ALTER TABLE "queue_tickets" DROP COLUMN "contract_usage_id"`);
    await queryRunner.query(`DROP INDEX "public"."uq_payments_patient_contract"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN "patient_contract_id"`);
    await queryRunner.query(`DROP TABLE "patient_contract_usages"`);
    await queryRunner.query(`DROP TABLE "patient_contract_counters"`);
    await queryRunner.query(`DROP TABLE "patient_contract_items"`);
    await queryRunner.query(`DROP TABLE "patient_contracts"`);
    await queryRunner.query(`DROP TYPE "public"."contract_payment_status"`);
    await queryRunner.query(`DROP TYPE "public"."patient_contract_status"`);
  }
}
