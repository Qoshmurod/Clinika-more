import { MigrationInterface, QueryRunner } from 'typeorm';

/** The lab services a site sample is tested by, so its analyses use reagent norms like registered patient tests. */
export class SiteSampleReagents1793004200000 implements MigrationInterface {
  name = 'SiteSampleReagents1793004200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "requirement_set_services" (
        "set_id" uuid NOT NULL,
        "service_id" uuid NOT NULL,
        "quantity" smallint NOT NULL DEFAULT 1,
        CONSTRAINT "pk_requirement_set_services" PRIMARY KEY ("set_id", "service_id"),
        CONSTRAINT "chk_requirement_set_services_quantity" CHECK ("quantity" BETWEEN 1 AND 100),
        CONSTRAINT "fk_requirement_set_services_set" FOREIGN KEY ("set_id") REFERENCES "requirement_sets"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_requirement_set_services_service" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`
      CREATE TABLE "test_protocol_services" (
        "protocol_id" uuid NOT NULL,
        "service_id" uuid NOT NULL,
        "day" date NOT NULL,
        "quantity" smallint NOT NULL DEFAULT 1,
        "stage" smallint,
        CONSTRAINT "pk_test_protocol_services" PRIMARY KEY ("protocol_id", "service_id"),
        CONSTRAINT "chk_test_protocol_services_quantity" CHECK ("quantity" BETWEEN 1 AND 100),
        CONSTRAINT "chk_test_protocol_services_stage" CHECK ("stage" IS NULL OR "stage" >= 1),
        CONSTRAINT "fk_test_protocol_services_protocol" FOREIGN KEY ("protocol_id") REFERENCES "test_protocols"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_test_protocol_services_service" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`CREATE INDEX "idx_test_protocol_services_day" ON "test_protocol_services" ("day", "service_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "test_protocol_services"`);
    await queryRunner.query(`DROP TABLE "requirement_set_services"`);
  }
}
