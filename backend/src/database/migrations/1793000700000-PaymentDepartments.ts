import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Payments by department: roles and accounts get department lists (role_departments, user_departments) and the new
 * PAYMENTS_VIEW_ALL code. Everyone who could see payments or reports before keeps seeing everything: the code is given
 * to every role and direct grant holding PAYMENTS_VIEW or a REPORTS_* code.
 */
const READERS = ['PAYMENTS_VIEW', 'REPORTS_DAILY', 'REPORTS_MONTHLY', 'REPORTS_YEARLY', 'REPORTS_EXPORT'];

export class PaymentDepartments1793000700000 implements MigrationInterface {
  name = 'PaymentDepartments1793000700000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "role_departments" (
      "role_id" uuid NOT NULL,
      "department_id" uuid NOT NULL,
      CONSTRAINT "PK_role_departments" PRIMARY KEY ("role_id", "department_id"),
      CONSTRAINT "FK_role_departments_role" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_role_departments_department" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE)`);
    await queryRunner.query(`CREATE TABLE "user_departments" (
      "user_id" uuid NOT NULL,
      "department_id" uuid NOT NULL,
      CONSTRAINT "PK_user_departments" PRIMARY KEY ("user_id", "department_id"),
      CONSTRAINT "FK_user_departments_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_user_departments_department" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE)`);
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission", "can_grant")
       SELECT "role_id", 'PAYMENTS_VIEW_ALL', bool_or("permission" = 'PAYMENTS_VIEW' AND "can_grant")
       FROM "role_permissions" WHERE "permission" = ANY($1) GROUP BY "role_id"
       ON CONFLICT DO NOTHING`,
      [READERS],
    );
    await queryRunner.query(
      `INSERT INTO "user_permissions" ("user_id", "permission", "can_grant")
       SELECT "user_id", 'PAYMENTS_VIEW_ALL', bool_or("permission" = 'PAYMENTS_VIEW' AND "can_grant")
       FROM "user_permissions" WHERE "permission" = ANY($1) GROUP BY "user_id"
       ON CONFLICT DO NOTHING`,
      [READERS],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" = 'PAYMENTS_VIEW_ALL'`);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" = 'PAYMENTS_VIEW_ALL'`);
    await queryRunner.query(`DROP TABLE "user_departments"`);
    await queryRunner.query(`DROP TABLE "role_departments"`);
  }
}
