import { MigrationInterface, QueryRunner } from 'typeorm';

/** The audit log became a super admin's only: AUDIT_VIEW left the catalog, so its stored role codes and grants go too. */
export class AuditSuperAdminOnly1793000600000 implements MigrationInterface {
  name = 'AuditSuperAdminOnly1793000600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" = 'AUDIT_VIEW'`);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" = 'AUDIT_VIEW'`);
  }

  public async down(): Promise<void> {
    // Who held AUDIT_VIEW is not kept: nothing to restore
  }
}
