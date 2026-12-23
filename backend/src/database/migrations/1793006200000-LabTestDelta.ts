import { MigrationInterface, QueryRunner } from 'typeorm';

/** When a value differs too much from the patient's previous one. Set by the laboratory per indicator; empty = no warning. */
export class LabTestDelta1793006200000 implements MigrationInterface {
  name = 'LabTestDelta1793006200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "lab_tests"
        ADD "delta_percent" numeric(7,2),
        ADD "delta_absolute" numeric(14,4),
        ADD "delta_days" integer,
        ADD "delta_answer" boolean NOT NULL DEFAULT false,
        ADD CONSTRAINT "chk_lab_tests_delta" CHECK (("delta_percent" IS NULL OR "delta_percent" > 0) AND ("delta_absolute" IS NULL OR "delta_absolute" > 0) AND ("delta_days" IS NULL OR "delta_days" > 0))`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "lab_tests" DROP CONSTRAINT "chk_lab_tests_delta",
        DROP COLUMN "delta_percent", DROP COLUMN "delta_absolute", DROP COLUMN "delta_days", DROP COLUMN "delta_answer"`);
  }
}
