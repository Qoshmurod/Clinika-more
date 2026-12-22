import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Analysis stages: a norm line belongs to an ordered stage of its service, and the lab marks at which stage a test's
 * result came out, so the stages after it are not deducted. A service without stages works as before (stage 1).
 */
export class NormStages1793003900000 implements MigrationInterface {
  name = 'NormStages1793003900000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "reagent_norm_stages" (
        "service_id" uuid NOT NULL,
        "position" smallint NOT NULL,
        "name" varchar(100) NOT NULL,
        CONSTRAINT "pk_reagent_norm_stages" PRIMARY KEY ("service_id", "position"),
        CONSTRAINT "chk_reagent_norm_stages_position" CHECK ("position" BETWEEN 1 AND 10),
        CONSTRAINT "fk_reagent_norm_stages_service" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`ALTER TABLE "reagent_norms" ADD "stage" smallint NOT NULL DEFAULT 1`);
    await queryRunner.query(`ALTER TABLE "reagent_norms" ADD CONSTRAINT "chk_reagent_norms_stage" CHECK ("stage" BETWEEN 1 AND 10)`);
    await queryRunner.query(`
      CREATE TABLE "lab_stage_stops" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "ticket_service_id" uuid NOT NULL,
        "service_id" uuid NOT NULL,
        "day" date NOT NULL,
        "stage" smallint NOT NULL,
        "reason" varchar(300),
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_by_id" uuid,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_lab_stage_stops" PRIMARY KEY ("id"),
        CONSTRAINT "uq_lab_stage_stops_line" UNIQUE ("ticket_service_id"),
        CONSTRAINT "chk_lab_stage_stops_stage" CHECK ("stage" BETWEEN 1 AND 10),
        CONSTRAINT "fk_lab_stage_stops_line" FOREIGN KEY ("ticket_service_id") REFERENCES "queue_ticket_services"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_lab_stage_stops_service" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_lab_stage_stops_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_stage_stops_updated_by" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_lab_stage_stops_day_service" ON "lab_stage_stops" ("day", "service_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "lab_stage_stops"`);
    await queryRunner.query(`ALTER TABLE "reagent_norms" DROP CONSTRAINT "chk_reagent_norms_stage"`);
    await queryRunner.query(`ALTER TABLE "reagent_norms" DROP COLUMN "stage"`);
    await queryRunner.query(`DROP TABLE "reagent_norm_stages"`);
  }
}
