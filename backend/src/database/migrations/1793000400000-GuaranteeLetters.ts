import { MigrationInterface, QueryRunner } from 'typeorm';

/** Guarantee letters and their templates (spec §7.1); the file lives in `file_data` (bytea). */
export class GuaranteeLetters1793000400000 implements MigrationInterface {
  name = 'GuaranteeLetters1793000400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."guarantee_letter_kind" AS ENUM('TEMPLATE', 'LETTER')`);
    await queryRunner.query(`CREATE TABLE "guarantee_letters" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "title" character varying(200) NOT NULL,
      "kind" "public"."guarantee_letter_kind" NOT NULL,
      "contract_id" uuid,
      "note" character varying(500),
      "file_name" character varying(200) NOT NULL,
      "file_mime" character varying(100) NOT NULL,
      "file_size" integer NOT NULL,
      "file_data" bytea NOT NULL,
      "created_by_id" uuid,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_guarantee_letters" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "idx_guarantee_letters_kind_created" ON "guarantee_letters" ("kind", "created_at")`);
    await queryRunner.query(`CREATE INDEX "idx_guarantee_letters_contract" ON "guarantee_letters" ("contract_id")`);
    const fk = (name: string, column: string, target: string) =>
      queryRunner.query(
        `ALTER TABLE "guarantee_letters" ADD CONSTRAINT "${name}" FOREIGN KEY ("${column}") REFERENCES "${target}"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
      );
    await fk('FK_770778a2720b8a344098313313e', 'contract_id', 'contracts');
    await fk('FK_a2a3bdc7d24bb0b13673455b568', 'created_by_id', 'users');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "guarantee_letters"`);
    await queryRunner.query(`DROP TYPE "public"."guarantee_letter_kind"`);
  }
}
