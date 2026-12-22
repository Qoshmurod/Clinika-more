import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Samples taken at an organization's site (water, food, air, swabs, sterility): the sampling act and what each of
 * its samples is. Such a sample shares the barcodes and status flow of `lab_samples` but has an act, not a patient.
 */
export class SamplingActs1793004000000 implements MigrationInterface {
  name = 'SamplingActs1793004000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "sampling_act_counters" (
        "year" smallint NOT NULL,
        "last_number" integer NOT NULL,
        CONSTRAINT "pk_sampling_act_counters" PRIMARY KEY ("year")
      )`);
    await queryRunner.query(`
      CREATE TABLE "sampling_acts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "act_number" varchar(20) NOT NULL,
        "contract_id" uuid,
        "organization" varchar(255) NOT NULL,
        "object_name" varchar(255) NOT NULL,
        "address" varchar(500),
        "sampled_at" timestamptz NOT NULL,
        "delivered_at" timestamptz NOT NULL,
        "conditions" varchar(500),
        "reason" varchar(300),
        "note" varchar(1000),
        "sampler_name" varchar(150) NOT NULL,
        "sampler_position" varchar(150),
        "representative_name" varchar(150),
        "representative_position" varchar(150),
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_sampling_acts" PRIMARY KEY ("id"),
        CONSTRAINT "chk_sampling_acts_times" CHECK ("delivered_at" >= "sampled_at"),
        CONSTRAINT "fk_sampling_acts_contract" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_sampling_acts_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_sampling_acts_number" ON "sampling_acts" ("act_number")`);
    await queryRunner.query(`CREATE INDEX "idx_sampling_acts_delivered" ON "sampling_acts" ("delivered_at")`);
    await queryRunner.query(`CREATE INDEX "idx_sampling_acts_contract" ON "sampling_acts" ("contract_id")`);

    await queryRunner.query(`ALTER TABLE "lab_samples" ALTER COLUMN "patient_id" DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE "lab_samples" ADD "sampling_act_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "lab_samples" ADD CONSTRAINT "fk_lab_samples_act" FOREIGN KEY ("sampling_act_id") REFERENCES "sampling_acts"("id") ON DELETE RESTRICT`,
    );
    await queryRunner.query(`ALTER TABLE "lab_samples" ADD CONSTRAINT "chk_lab_samples_source" CHECK (("patient_id" IS NULL) <> ("sampling_act_id" IS NULL))`);
    await queryRunner.query(`CREATE INDEX "idx_lab_samples_act" ON "lab_samples" ("sampling_act_id")`);

    await queryRunner.query(`
      CREATE TABLE "lab_sample_objects" (
        "sample_id" uuid NOT NULL,
        "position" smallint NOT NULL,
        "kind" varchar(12) NOT NULL,
        "name" varchar(200) NOT NULL,
        "sampling_point" varchar(200),
        "manufacturer" varchar(200),
        "produced_on" date,
        "production_shift" varchar(30),
        "batch_size" varchar(60),
        "batch_number" varchar(60),
        "amount" varchar(60),
        "document_number" varchar(100),
        "packaging" varchar(100),
        "normative_document" varchar(300),
        "purpose" varchar(300),
        CONSTRAINT "pk_lab_sample_objects" PRIMARY KEY ("sample_id"),
        CONSTRAINT "chk_lab_sample_objects_kind" CHECK ("kind" IN ('WATER', 'FOOD', 'AIR', 'SWAB', 'STERILITY', 'OTHER')),
        CONSTRAINT "fk_lab_sample_objects_sample" FOREIGN KEY ("sample_id") REFERENCES "lab_samples"("id") ON DELETE CASCADE
      )`);
  }

  /** Samples without a patient cannot exist in the earlier schema, so they are deleted together with their acts. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "lab_sample_objects"`);
    await queryRunner.query(`DELETE FROM "lab_samples" WHERE "sampling_act_id" IS NOT NULL`);
    await queryRunner.query(`DROP INDEX "idx_lab_samples_act"`);
    await queryRunner.query(`ALTER TABLE "lab_samples" DROP CONSTRAINT "chk_lab_samples_source"`);
    await queryRunner.query(`ALTER TABLE "lab_samples" DROP CONSTRAINT "fk_lab_samples_act"`);
    await queryRunner.query(`ALTER TABLE "lab_samples" DROP COLUMN "sampling_act_id"`);
    await queryRunner.query(`ALTER TABLE "lab_samples" ALTER COLUMN "patient_id" SET NOT NULL`);
    await queryRunner.query(`DROP TABLE "sampling_acts"`);
    await queryRunner.query(`DROP TABLE "sampling_act_counters"`);
  }
}
