import { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_CODES = ['HYGIENE_TRAINING_MANAGE', 'HYGIENE_TRAINING_APPROVE'];

/** Hygiene training ("sanitary minimum"): programs, groups, participants with their test result, and certificates. */
export class HygieneTraining1793004400000 implements MigrationInterface {
  name = 'HygieneTraining1793004400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "hygiene_programs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" varchar(200) NOT NULL,
        "audience" varchar(500),
        "hours" smallint,
        "pass_percent" smallint,
        "validity_months" smallint,
        "certificate_title" varchar(200),
        "certificate_text" varchar(1000),
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_hygiene_programs" PRIMARY KEY ("id"),
        CONSTRAINT "chk_hygiene_programs_values" CHECK ("hours" > 0 AND "pass_percent" BETWEEN 1 AND 100 AND "validity_months" > 0)
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_hygiene_programs_name" ON "hygiene_programs" (lower("name"))`);

    await queryRunner.query(`
      CREATE TABLE "hygiene_counters" (
        "kind" varchar(12) NOT NULL,
        "year" smallint NOT NULL,
        "last_number" integer NOT NULL,
        CONSTRAINT "pk_hygiene_counters" PRIMARY KEY ("kind", "year")
      )`);
    await queryRunner.query(`
      CREATE TABLE "hygiene_groups" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "group_number" varchar(20) NOT NULL,
        "program_id" uuid NOT NULL,
        "program_name" varchar(200) NOT NULL,
        "hours" smallint,
        "pass_percent" smallint,
        "contract_id" uuid,
        "organization" varchar(255),
        "trainer_name" varchar(150) NOT NULL,
        "starts_on" date NOT NULL,
        "ends_on" date NOT NULL,
        "note" varchar(1000),
        "status" varchar(10) NOT NULL DEFAULT 'DRAFT',
        "certificate_title" varchar(200),
        "certificate_text" varchar(1000),
        "created_by_id" uuid,
        "submitted_at" timestamptz,
        "submitted_by_id" uuid,
        "approved_at" timestamptz,
        "approved_by_id" uuid,
        "return_reason" varchar(500),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_hygiene_groups" PRIMARY KEY ("id"),
        CONSTRAINT "chk_hygiene_groups_status" CHECK ("status" IN ('DRAFT', 'SUBMITTED', 'APPROVED')),
        CONSTRAINT "chk_hygiene_groups_dates" CHECK ("ends_on" >= "starts_on"),
        CONSTRAINT "fk_hygiene_groups_program" FOREIGN KEY ("program_id") REFERENCES "hygiene_programs"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_hygiene_groups_contract" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_hygiene_groups_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_hygiene_groups_submitted_by" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_hygiene_groups_approved_by" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_hygiene_groups_number" ON "hygiene_groups" ("group_number")`);
    await queryRunner.query(`CREATE INDEX "idx_hygiene_groups_starts" ON "hygiene_groups" ("starts_on")`);
    await queryRunner.query(`CREATE INDEX "idx_hygiene_groups_program" ON "hygiene_groups" ("program_id")`);
    await queryRunner.query(`CREATE INDEX "idx_hygiene_groups_contract" ON "hygiene_groups" ("contract_id")`);

    await queryRunner.query(`
      CREATE TABLE "hygiene_participants" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "group_id" uuid NOT NULL,
        "position" smallint NOT NULL,
        "full_name" varchar(200) NOT NULL,
        "birth_date" date,
        "job" varchar(150),
        "attended" boolean NOT NULL DEFAULT true,
        "correct" smallint,
        "total" smallint,
        "passed" boolean,
        "certificate_number" varchar(20),
        "issued_on" date,
        "valid_until" date,
        "revoked_at" timestamptz,
        "revoked_by_id" uuid,
        "revoke_reason" varchar(500),
        CONSTRAINT "pk_hygiene_participants" PRIMARY KEY ("id"),
        CONSTRAINT "chk_hygiene_participants_score" CHECK (("correct" IS NULL) = ("total" IS NULL) AND "correct" BETWEEN 0 AND "total" AND "total" > 0),
        CONSTRAINT "chk_hygiene_participants_certificate" CHECK (("certificate_number" IS NULL) = ("issued_on" IS NULL)),
        CONSTRAINT "fk_hygiene_participants_group" FOREIGN KEY ("group_id") REFERENCES "hygiene_groups"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_hygiene_participants_revoked_by" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_hygiene_participants_group" ON "hygiene_participants" ("group_id")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_hygiene_participants_certificate" ON "hygiene_participants" ("certificate_number")`);
    await queryRunner.query(`CREATE INDEX "idx_hygiene_participants_valid" ON "hygiene_participants" ("valid_until")`);

    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission")
       SELECT r.id, c.code FROM "roles" r CROSS JOIN unnest($1::varchar[]) AS c(code) WHERE lower(r."name") = 'administrator'
       ON CONFLICT DO NOTHING`,
      [NEW_CODES],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" = ANY($1::varchar[])`, [NEW_CODES]);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" = ANY($1::varchar[])`, [NEW_CODES]);
    for (const table of ['hygiene_participants', 'hygiene_groups', 'hygiene_counters', 'hygiene_programs']) await queryRunner.query(`DROP TABLE "${table}"`);
  }
}
