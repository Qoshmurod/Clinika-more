import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bacteriology results: the laboratory's catalogs of microorganisms and antibiotics, the microorganisms found in a
 * report with their antibiotic sensitivity, and preliminary results issued before the final one.
 */
export class Microbiology1793004300000 implements MigrationInterface {
  name = 'Microbiology1793004300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['lab_organisms', 'lab_antibiotics']) {
      await queryRunner.query(`
        CREATE TABLE "${table}" (
          "id" uuid NOT NULL DEFAULT gen_random_uuid(),
          "name" varchar(200) NOT NULL,
          "is_active" boolean NOT NULL DEFAULT true,
          "created_at" timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT "pk_${table}" PRIMARY KEY ("id")
        )`);
      await queryRunner.query(`CREATE UNIQUE INDEX "uq_${table}_name" ON "${table}" (lower("name"))`);
    }
    await queryRunner.query(`
      CREATE TABLE "lab_organism_antibiotics" (
        "organism_id" uuid NOT NULL,
        "antibiotic_id" uuid NOT NULL,
        "position" smallint NOT NULL,
        CONSTRAINT "pk_lab_organism_antibiotics" PRIMARY KEY ("organism_id", "antibiotic_id"),
        CONSTRAINT "fk_lab_organism_antibiotics_organism" FOREIGN KEY ("organism_id") REFERENCES "lab_organisms"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_lab_organism_antibiotics_antibiotic" FOREIGN KEY ("antibiotic_id") REFERENCES "lab_antibiotics"("id") ON DELETE CASCADE
      )`);

    await queryRunner.query(`ALTER TABLE "lab_reports" ADD "sensitivity_standard" varchar(200)`);
    await queryRunner.query(`ALTER TABLE "lab_reports" ADD "is_preliminary" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "lab_reports" ADD CONSTRAINT "chk_lab_reports_preliminary" CHECK (NOT "is_preliminary" OR "status" = 'SUBMITTED')`);
    await queryRunner.query(`
      CREATE TABLE "lab_report_isolates" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "report_id" uuid NOT NULL,
        "position" smallint NOT NULL,
        "organism_id" uuid NOT NULL,
        "organism_name" varchar(200) NOT NULL,
        "quantity" varchar(60),
        "note" varchar(300),
        CONSTRAINT "pk_lab_report_isolates" PRIMARY KEY ("id"),
        CONSTRAINT "fk_lab_report_isolates_report" FOREIGN KEY ("report_id") REFERENCES "lab_reports"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_lab_report_isolates_organism" FOREIGN KEY ("organism_id") REFERENCES "lab_organisms"("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`CREATE INDEX "idx_lab_report_isolates_report" ON "lab_report_isolates" ("report_id")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_report_isolates_organism" ON "lab_report_isolates" ("organism_id")`);
    await queryRunner.query(`
      CREATE TABLE "lab_isolate_sensitivities" (
        "isolate_id" uuid NOT NULL,
        "antibiotic_id" uuid NOT NULL,
        "position" smallint NOT NULL,
        "antibiotic_name" varchar(200) NOT NULL,
        "zone_mm" numeric(4,1),
        "mic" varchar(20),
        "category" varchar(1),
        CONSTRAINT "pk_lab_isolate_sensitivities" PRIMARY KEY ("isolate_id", "antibiotic_id"),
        CONSTRAINT "chk_lab_isolate_sensitivities_category" CHECK ("category" IS NULL OR "category" IN ('S', 'I', 'R')),
        CONSTRAINT "fk_lab_isolate_sensitivities_isolate" FOREIGN KEY ("isolate_id") REFERENCES "lab_report_isolates"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_lab_isolate_sensitivities_antibiotic" FOREIGN KEY ("antibiotic_id") REFERENCES "lab_antibiotics"("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`CREATE INDEX "idx_lab_isolate_sensitivities_antibiotic" ON "lab_isolate_sensitivities" ("antibiotic_id")`);
    await queryRunner.query(`
      CREATE TABLE "lab_report_preliminaries" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "report_id" uuid NOT NULL,
        "issued_at" timestamptz NOT NULL,
        "submitted_by_id" uuid,
        "approved_by_id" uuid,
        "pdf" bytea NOT NULL,
        CONSTRAINT "pk_lab_report_preliminaries" PRIMARY KEY ("id"),
        CONSTRAINT "fk_lab_report_preliminaries_report" FOREIGN KEY ("report_id") REFERENCES "lab_reports"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_report_preliminaries_submitted_by" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_report_preliminaries_approved_by" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_lab_report_preliminaries_report" ON "lab_report_preliminaries" ("report_id", "issued_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['lab_report_preliminaries', 'lab_isolate_sensitivities', 'lab_report_isolates']) await queryRunner.query(`DROP TABLE "${table}"`);
    await queryRunner.query(`ALTER TABLE "lab_reports" DROP CONSTRAINT "chk_lab_reports_preliminary"`);
    await queryRunner.query(`ALTER TABLE "lab_reports" DROP COLUMN "is_preliminary"`);
    await queryRunner.query(`ALTER TABLE "lab_reports" DROP COLUMN "sensitivity_standard"`);
    for (const table of ['lab_organism_antibiotics', 'lab_antibiotics', 'lab_organisms']) await queryRunner.query(`DROP TABLE "${table}"`);
  }
}
