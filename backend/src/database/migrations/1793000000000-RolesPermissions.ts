import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Account types + dynamic roles/permissions (spec §3.1, §3.9).
 * Permission codes are literal here on purpose: the migration must not change when the catalog does.
 */
const NEW_AUDIT_ACTIONS = ['GRANT', 'REVOKE', 'DAY_CLOSE', 'DAY_REOPEN', 'IMPORT', 'UPLOAD', 'SYSTEM_UPDATE'];

const ALL_PERMISSIONS = [
  'PAYMENTS_VIEW', 'PAYMENTS_CREATE', 'PAYMENTS_EDIT', 'PAYMENTS_DELETE',
  'REPORTS_DAILY', 'REPORTS_MONTHLY', 'REPORTS_YEARLY', 'REPORTS_EXPORT',
  'DAY_CLOSE',
  'PATIENTS_VIEW', 'PATIENTS_CREATE', 'PATIENTS_NAME_EDIT', 'PATIENTS_DELETE', 'PATIENTS_IMPORT',
  'APPOINTMENTS_VIEW', 'APPOINTMENTS_MANAGE',
  'SERVICES_VIEW', 'SERVICES_MANAGE', 'DOCTORS_VIEW', 'DOCTORS_MANAGE',
  'STAFF_VIEW', 'STAFF_MANAGE',
  'CONTRACTS_VIEW', 'CONTRACTS_MANAGE',
  'GUARANTEE_LETTERS_VIEW', 'GUARANTEE_LETTERS_UPLOAD',
  'AUDIT_VIEW',
  'SYSTEM_UPDATE',
];

const REGISTRAR_PERMISSIONS = [
  'PAYMENTS_VIEW', 'PAYMENTS_CREATE', 'PATIENTS_VIEW', 'PATIENTS_CREATE', 'PATIENTS_NAME_EDIT',
  'APPOINTMENTS_VIEW', 'APPOINTMENTS_MANAGE', 'SERVICES_VIEW', 'DOCTORS_VIEW', 'CONTRACTS_VIEW', 'GUARANTEE_LETTERS_VIEW',
];

export class RolesPermissions1793000000000 implements MigrationInterface {
  name = 'RolesPermissions1793000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Account types: ADMIN → SUPER_ADMIN, REGISTRAR → STAFF (existing rows follow the renamed label)
    await queryRunner.query(`ALTER TYPE "public"."user_role" RENAME VALUE 'ADMIN' TO 'SUPER_ADMIN'`);
    await queryRunner.query(`ALTER TYPE "public"."user_role" RENAME VALUE 'REGISTRAR' TO 'STAFF'`);

    // 2. New audit actions (not used in this transaction — PostgreSQL forbids using a value added in the same one)
    for (const action of NEW_AUDIT_ACTIONS) {
      await queryRunner.query(`ALTER TYPE "public"."audit_action" ADD VALUE IF NOT EXISTS '${action}'`);
    }

    // 3. Tables and columns
    await queryRunner.query(`CREATE TABLE "roles" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "name" character varying(80) NOT NULL,
      "description" character varying(300),
      "is_system" boolean NOT NULL DEFAULT false,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_c1433d71a4838793a49dcad46ab" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_roles_name" ON "roles" (lower("name"))`);
    await queryRunner.query(`CREATE TABLE "role_permissions" (
      "role_id" uuid NOT NULL,
      "permission" character varying(64) NOT NULL,
      CONSTRAINT "PK_0167acb6e0ccfcf0c6c140cec4a" PRIMARY KEY ("role_id", "permission"))`);
    await queryRunner.query(`CREATE TABLE "user_permissions" (
      "user_id" uuid NOT NULL,
      "permission" character varying(64) NOT NULL,
      "can_grant" boolean NOT NULL DEFAULT false,
      "granted_by_id" uuid,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_cd68dee04a4612c22eb68209269" PRIMARY KEY ("user_id", "permission"))`);
    await queryRunner.query(`ALTER TABLE "users" ADD "role_id" uuid`);
    await queryRunner.query(`CREATE INDEX "idx_users_role_id" ON "users" ("role_id")`);
    await queryRunner.query(`ALTER TABLE "audit_logs" ADD "is_super_admin" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "login_history" ADD "is_super_admin" boolean NOT NULL DEFAULT false`);

    const fk = (table: string, name: string, column: string, target: string, onDelete: 'CASCADE' | 'SET NULL') =>
      queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${name}" FOREIGN KEY ("${column}") REFERENCES "${target}"("id") ON DELETE ${onDelete} ON UPDATE NO ACTION`,
      );
    await fk('role_permissions', 'FK_178199805b901ccd220ab7740ec', 'role_id', 'roles', 'CASCADE');
    await fk('users', 'FK_a2cecd1a3531c0b041e29ba46e1', 'role_id', 'roles', 'SET NULL');
    await fk('user_permissions', 'FK_3495bd31f1862d02931e8e8d2e8', 'user_id', 'users', 'CASCADE');
    await fk('user_permissions', 'FK_26df3711f37a42b3198376f29fa', 'granted_by_id', 'users', 'SET NULL');

    // 4. Preset roles
    const presets: [string, string, string[]][] = [
      ['Administrator', 'Barcha ruxsatlar', ALL_PERMISSIONS],
      ['Registrator', 'Registratura: kassa, bemorlar, navbat', REGISTRAR_PERMISSIONS],
    ];
    for (const [name, description, permissions] of presets) {
      await queryRunner.query(`INSERT INTO "roles" ("name", "description", "is_system") VALUES ($1, $2, true)`, [name, description]);
      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role_id", "permission")
         SELECT r."id", p FROM "roles" r CROSS JOIN unnest($2::varchar[]) AS p WHERE lower(r."name") = lower($1)`,
        [name, permissions],
      );
    }

    // 5. Former registrars keep today's abilities through the "Registrator" role
    await queryRunner.query(
      `UPDATE "users" SET "role_id" = (SELECT "id" FROM "roles" WHERE lower("name") = 'registrator')
       WHERE "role" = 'STAFF' AND "role_id" IS NULL`,
    );

    // 6. History written by (former) admins becomes super-admin-only
    await queryRunner.query(
      `UPDATE "audit_logs" SET "is_super_admin" = true WHERE "user_id" IN (SELECT "id" FROM "users" WHERE "role" = 'SUPER_ADMIN')`,
    );
    await queryRunner.query(
      `UPDATE "login_history" SET "is_super_admin" = true WHERE "user_id" IN (SELECT "id" FROM "users" WHERE "role" = 'SUPER_ADMIN')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "user_permissions" DROP CONSTRAINT "FK_26df3711f37a42b3198376f29fa"`);
    await queryRunner.query(`ALTER TABLE "user_permissions" DROP CONSTRAINT "FK_3495bd31f1862d02931e8e8d2e8"`);
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "FK_a2cecd1a3531c0b041e29ba46e1"`);
    await queryRunner.query(`ALTER TABLE "role_permissions" DROP CONSTRAINT "FK_178199805b901ccd220ab7740ec"`);
    await queryRunner.query(`ALTER TABLE "login_history" DROP COLUMN "is_super_admin"`);
    await queryRunner.query(`ALTER TABLE "audit_logs" DROP COLUMN "is_super_admin"`);
    await queryRunner.query(`DROP INDEX "public"."idx_users_role_id"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "role_id"`);
    await queryRunner.query(`DROP TABLE "user_permissions"`);
    await queryRunner.query(`DROP TABLE "role_permissions"`);
    await queryRunner.query(`DROP INDEX "public"."uq_roles_name"`);
    await queryRunner.query(`DROP TABLE "roles"`);
    // The added audit_action values stay: PostgreSQL cannot drop an enum value (harmless — nothing old uses them).
    await queryRunner.query(`ALTER TYPE "public"."user_role" RENAME VALUE 'STAFF' TO 'REGISTRAR'`);
    await queryRunner.query(`ALTER TYPE "public"."user_role" RENAME VALUE 'SUPER_ADMIN' TO 'ADMIN'`);
  }
}
