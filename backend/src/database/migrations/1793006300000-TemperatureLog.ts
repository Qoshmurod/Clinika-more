import { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_CODE = 'TEMPERATURE_ENTER';

/** Temperature log of fridges, freezers and thermostats. Ranges and reading times are the laboratory's own. */
export class TemperatureLog1793006300000 implements MigrationInterface {
  name = 'TemperatureLog1793006300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "temperature_points" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "equipment_id" uuid NOT NULL,
        "name" varchar(100),
        "closed_on" date,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_temperature_points" PRIMARY KEY ("id"),
        CONSTRAINT "fk_temperature_points_equipment" FOREIGN KEY ("equipment_id") REFERENCES "equipment"("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`CREATE INDEX "idx_temperature_points_equipment" ON "temperature_points" ("equipment_id")`);

    await queryRunner.query(`
      CREATE TABLE "temperature_schedules" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "point_id" uuid NOT NULL,
        "valid_from" date NOT NULL,
        "low" numeric(5,1),
        "high" numeric(5,1),
        "shifts" jsonb NOT NULL,
        "weekdays" jsonb NOT NULL,
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL,
        CONSTRAINT "pk_temperature_schedules" PRIMARY KEY ("id"),
        CONSTRAINT "uq_temperature_schedules_from" UNIQUE ("point_id", "valid_from"),
        CONSTRAINT "chk_temperature_schedules_limits" CHECK (("low" IS NOT NULL OR "high" IS NOT NULL) AND ("low" IS NULL OR "high" IS NULL OR "low" <= "high")),
        CONSTRAINT "fk_temperature_schedules_point" FOREIGN KEY ("point_id") REFERENCES "temperature_points"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_temperature_schedules_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);

    await queryRunner.query(`
      CREATE TABLE "temperature_readings" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "point_id" uuid NOT NULL,
        "day" date NOT NULL,
        "shift" smallint NOT NULL,
        "value" numeric(5,1),
        "low" numeric(5,1),
        "high" numeric(5,1),
        "is_out" boolean NOT NULL DEFAULT false,
        "is_late" boolean NOT NULL DEFAULT false,
        "note" varchar(500),
        "action" varchar(500),
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL,
        "corrected_at" timestamptz,
        "correct_reason" varchar(500),
        CONSTRAINT "pk_temperature_readings" PRIMARY KEY ("id"),
        CONSTRAINT "uq_temperature_readings_slot" UNIQUE ("point_id", "day", "shift"),
        CONSTRAINT "chk_temperature_readings_value" CHECK ("value" IS NOT NULL OR "note" IS NOT NULL),
        CONSTRAINT "fk_temperature_readings_point" FOREIGN KEY ("point_id") REFERENCES "temperature_points"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_temperature_readings_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_temperature_readings_day" ON "temperature_readings" ("day")`);

    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission") SELECT r.id, $1::varchar FROM "roles" r WHERE lower(r."name") = 'administrator' ON CONFLICT DO NOTHING`,
      [NEW_CODE],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" = $1`, [NEW_CODE]);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" = $1`, [NEW_CODE]);
    for (const table of ['temperature_readings', 'temperature_schedules', 'temperature_points']) await queryRunner.query(`DROP TABLE "${table}"`);
  }
}
