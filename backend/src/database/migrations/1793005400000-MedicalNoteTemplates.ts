import { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_CODE = 'MEDICAL_TEMPLATES_MANAGE';

/** Text templates for visit notes, per department or for all of them. */
export class MedicalNoteTemplates1793005400000 implements MigrationInterface {
  name = 'MedicalNoteTemplates1793005400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "medical_note_templates" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" varchar(150) NOT NULL,
        "department_id" uuid,
        "complaint" text,
        "anamnesis" text,
        "findings" text,
        "diagnosis" text,
        "diagnosis_code" varchar(10),
        "recommendations" text,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_medical_note_templates" PRIMARY KEY ("id"),
        CONSTRAINT "fk_medical_note_templates_department" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`CREATE INDEX "idx_medical_note_templates_department" ON "medical_note_templates" ("department_id")`);
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission")
       SELECT r.id, $1::varchar FROM "roles" r WHERE lower(r."name") = 'administrator'
       ON CONFLICT DO NOTHING`,
      [NEW_CODE],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" = $1`, [NEW_CODE]);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" = $1`, [NEW_CODE]);
    await queryRunner.query(`DROP TABLE "medical_note_templates"`);
  }
}
