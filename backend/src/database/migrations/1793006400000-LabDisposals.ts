import { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_CODE = 'LAB_DISPOSALS_ENTER';

/** Log of samples and cultures made harmless. Methods and the second person are the laboratory's own choice. */
export class LabDisposals1793006400000 implements MigrationInterface {
  name = 'LabDisposals1793006400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "lab_disposals" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "number" SERIAL NOT NULL,
        "disposed_at" timestamptz NOT NULL,
        "method" varchar(200) NOT NULL,
        "conditions" varchar(300),
        "equipment_id" uuid,
        "performed_by" varchar(200),
        "note" varchar(500),
        "needs_confirmation" boolean NOT NULL DEFAULT false,
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL,
        "confirmed_by_id" uuid,
        "confirmed_at" timestamptz,
        "cancelled_by_id" uuid,
        "cancelled_at" timestamptz,
        "cancel_reason" varchar(500),
        CONSTRAINT "pk_lab_disposals" PRIMARY KEY ("id"),
        CONSTRAINT "chk_lab_disposals_cancel" CHECK (("cancelled_at" IS NULL) = ("cancel_reason" IS NULL)),
        CONSTRAINT "fk_lab_disposals_equipment" FOREIGN KEY ("equipment_id") REFERENCES "equipment"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_disposals_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_disposals_confirmed_by" FOREIGN KEY ("confirmed_by_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_lab_disposals_cancelled_by" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_lab_disposals_number" ON "lab_disposals" ("number")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_disposals_disposed" ON "lab_disposals" ("disposed_at")`);

    await queryRunner.query(`
      CREATE TABLE "lab_disposal_items" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "disposal_id" uuid NOT NULL,
        "position" smallint NOT NULL,
        "kind" varchar(10) NOT NULL,
        "sample_id" uuid,
        "name" varchar(200),
        "quantity" varchar(100),
        "active" boolean NOT NULL DEFAULT true,
        CONSTRAINT "pk_lab_disposal_items" PRIMARY KEY ("id"),
        CONSTRAINT "chk_lab_disposal_items_kind" CHECK ("kind" IN ('SAMPLE', 'CULTURE', 'OTHER')),
        CONSTRAINT "chk_lab_disposal_items_what" CHECK (CASE WHEN "kind" = 'SAMPLE' THEN "sample_id" IS NOT NULL ELSE "name" IS NOT NULL END),
        CONSTRAINT "fk_lab_disposal_items_disposal" FOREIGN KEY ("disposal_id") REFERENCES "lab_disposals"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_lab_disposal_items_sample" FOREIGN KEY ("sample_id") REFERENCES "lab_samples"("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`CREATE INDEX "idx_lab_disposal_items_disposal" ON "lab_disposal_items" ("disposal_id")`);
    await queryRunner.query(`CREATE INDEX "idx_lab_disposal_items_sample" ON "lab_disposal_items" ("sample_id")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_lab_disposal_items_sample" ON "lab_disposal_items" ("sample_id") WHERE "kind" = 'SAMPLE' AND "active"`);

    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission") SELECT r.id, $1::varchar FROM "roles" r WHERE lower(r."name") = 'administrator' ON CONFLICT DO NOTHING`,
      [NEW_CODE],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" = $1`, [NEW_CODE]);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" = $1`, [NEW_CODE]);
    await queryRunner.query(`DROP TABLE "lab_disposal_items"`);
    await queryRunner.query(`DROP TABLE "lab_disposals"`);
  }
}
