import { MigrationInterface, QueryRunner } from 'typeorm';

/** Requirement sets (indicators and limits per kind of site sample) and the test protocols made from them. */
export class TestProtocols1793004100000 implements MigrationInterface {
  name = 'TestProtocols1793004100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "requirement_sets" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "kind" varchar(12) NOT NULL,
        "name" varchar(200) NOT NULL,
        "object_document" varchar(300),
        "method_document" varchar(300),
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_requirement_sets" PRIMARY KEY ("id"),
        CONSTRAINT "chk_requirement_sets_kind" CHECK ("kind" IN ('WATER', 'FOOD', 'AIR', 'SWAB', 'STERILITY', 'OTHER'))
      )`);
    await queryRunner.query(`
      CREATE TABLE "requirement_set_items" (
        "set_id" uuid NOT NULL,
        "test_id" uuid NOT NULL,
        "position" smallint NOT NULL,
        "low" numeric(16,6),
        "high" numeric(16,6),
        "text" varchar(200),
        CONSTRAINT "pk_requirement_set_items" PRIMARY KEY ("set_id", "test_id"),
        CONSTRAINT "chk_requirement_set_items_limits" CHECK ("low" IS NULL OR "high" IS NULL OR "low" <= "high"),
        CONSTRAINT "fk_requirement_set_items_set" FOREIGN KEY ("set_id") REFERENCES "requirement_sets"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_requirement_set_items_test" FOREIGN KEY ("test_id") REFERENCES "lab_tests"("id") ON DELETE RESTRICT
      )`);

    await queryRunner.query(`
      CREATE TABLE "test_protocol_counters" (
        "year" smallint NOT NULL,
        "last_number" integer NOT NULL,
        CONSTRAINT "pk_test_protocol_counters" PRIMARY KEY ("year")
      )`);
    await queryRunner.query(`
      CREATE TABLE "test_protocols" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "sample_id" uuid NOT NULL,
        "protocol_number" varchar(20),
        "revision" smallint NOT NULL DEFAULT 0,
        "status" varchar(10) NOT NULL DEFAULT 'DRAFT',
        "object_document" varchar(300),
        "method_document" varchar(300),
        "marking" varchar(300),
        "conditions" varchar(300),
        "tested_from" date,
        "tested_to" date,
        "note" varchar(2000),
        "created_by_id" uuid,
        "submitted_at" timestamptz,
        "submitted_by_id" uuid,
        "approved_at" timestamptz,
        "approved_by_id" uuid,
        "return_reason" varchar(500),
        "verify_code" varchar(16),
        "pdf" bytea,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_test_protocols" PRIMARY KEY ("id"),
        CONSTRAINT "chk_test_protocols_status" CHECK ("status" IN ('DRAFT', 'SUBMITTED', 'APPROVED')),
        CONSTRAINT "chk_test_protocols_approved" CHECK ("status" <> 'APPROVED' OR ("protocol_number" IS NOT NULL AND "verify_code" IS NOT NULL AND "pdf" IS NOT NULL AND "approved_at" IS NOT NULL)),
        CONSTRAINT "chk_test_protocols_dates" CHECK ("tested_from" IS NULL OR "tested_to" IS NULL OR "tested_from" <= "tested_to"),
        CONSTRAINT "fk_test_protocols_sample" FOREIGN KEY ("sample_id") REFERENCES "lab_samples"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_test_protocols_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_test_protocols_submitted_by" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_test_protocols_approved_by" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_test_protocols_sample" ON "test_protocols" ("sample_id")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_test_protocols_number" ON "test_protocols" ("protocol_number")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_test_protocols_verify_code" ON "test_protocols" ("verify_code")`);
    await queryRunner.query(`CREATE INDEX "idx_test_protocols_status" ON "test_protocols" ("status", "updated_at")`);

    await queryRunner.query(`
      CREATE TABLE "test_protocol_values" (
        "protocol_id" uuid NOT NULL,
        "test_id" uuid NOT NULL,
        "position" smallint NOT NULL,
        "test_name" varchar(200) NOT NULL,
        "unit" varchar(30),
        "result_type" varchar(10) NOT NULL,
        "options" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "low" numeric(16,6),
        "high" numeric(16,6),
        "text" varchar(200),
        "value" varchar(200),
        "conforms" boolean,
        CONSTRAINT "pk_test_protocol_values" PRIMARY KEY ("protocol_id", "test_id"),
        CONSTRAINT "fk_test_protocol_values_protocol" FOREIGN KEY ("protocol_id") REFERENCES "test_protocols"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_test_protocol_values_test" FOREIGN KEY ("test_id") REFERENCES "lab_tests"("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`CREATE INDEX "idx_test_protocol_values_test" ON "test_protocol_values" ("test_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['test_protocol_values', 'test_protocols', 'test_protocol_counters', 'requirement_set_items', 'requirement_sets']) {
      await queryRunner.query(`DROP TABLE "${table}"`);
    }
  }
}
