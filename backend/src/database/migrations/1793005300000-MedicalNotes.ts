import { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_CODES = ['MEDICAL_RECORDS_VIEW', 'MEDICAL_RECORDS_VIEW_ALL'];

/** Visit notes of the medical record. The database itself refuses to change or delete a signed note or an addendum. */
export class MedicalNotes1793005300000 implements MigrationInterface {
  name = 'MedicalNotes1793005300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const action of ['VIEW', 'SIGN']) await queryRunner.query(`ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS '${action}'`);
    await queryRunner.query(`
      CREATE TABLE "medical_notes" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "visit_id" uuid NOT NULL,
        "doctor_id" uuid NOT NULL,
        "status" varchar(10) NOT NULL DEFAULT 'DRAFT',
        "version" integer NOT NULL DEFAULT 1,
        "complaint" text,
        "anamnesis" text,
        "findings" text,
        "diagnosis" text,
        "diagnosis_code" varchar(10),
        "recommendations" text,
        "signed_at" timestamptz,
        "signed_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_medical_notes" PRIMARY KEY ("id"),
        CONSTRAINT "uq_medical_notes_visit" UNIQUE ("visit_id"),
        CONSTRAINT "chk_medical_notes_status" CHECK ("status" IN ('DRAFT', 'SIGNED')),
        CONSTRAINT "chk_medical_notes_signed" CHECK (("status" = 'SIGNED') = ("signed_at" IS NOT NULL AND "signed_by_id" IS NOT NULL)),
        CONSTRAINT "fk_medical_notes_visit" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_medical_notes_doctor" FOREIGN KEY ("doctor_id") REFERENCES "doctors"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_medical_notes_signed_by" FOREIGN KEY ("signed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`CREATE INDEX "idx_medical_notes_drafts" ON "medical_notes" ("doctor_id") WHERE "status" = 'DRAFT'`);
    await queryRunner.query(`
      CREATE TABLE "medical_note_addenda" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "note_id" uuid NOT NULL,
        "text" text NOT NULL,
        "author_id" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_medical_note_addenda" PRIMARY KEY ("id"),
        CONSTRAINT "fk_medical_note_addenda_note" FOREIGN KEY ("note_id") REFERENCES "medical_notes"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_medical_note_addenda_author" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`CREATE INDEX "idx_medical_note_addenda_note" ON "medical_note_addenda" ("note_id", "created_at")`);

    await queryRunner.query(`
      CREATE FUNCTION "refuse_signed_record_change"() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'A signed medical record cannot be changed or deleted (%)', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
      END $$`);
    await queryRunner.query(
      `CREATE TRIGGER "trg_medical_notes_signed" BEFORE UPDATE OR DELETE ON "medical_notes" FOR EACH ROW WHEN (OLD."status" = 'SIGNED') EXECUTE FUNCTION "refuse_signed_record_change"()`,
    );
    await queryRunner.query(
      `CREATE TRIGGER "trg_medical_note_addenda_fixed" BEFORE UPDATE OR DELETE ON "medical_note_addenda" FOR EACH ROW EXECUTE FUNCTION "refuse_signed_record_change"()`,
    );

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
    await queryRunner.query(`DROP TABLE "medical_note_addenda"`);
    await queryRunner.query(`DROP TABLE "medical_notes"`);
    await queryRunner.query(`DROP FUNCTION "refuse_signed_record_change"()`);
  }
}
