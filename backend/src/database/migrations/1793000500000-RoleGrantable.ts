import { MigrationInterface, QueryRunner } from 'typeorm';

/** Role-level delegation: every holder of a role may pass on the role's codes flagged `can_grant`. */
export class RoleGrantable1793000500000 implements MigrationInterface {
  name = 'RoleGrantable1793000500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "role_permissions" ADD "can_grant" boolean NOT NULL DEFAULT false`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "role_permissions" DROP COLUMN "can_grant"`);
  }
}
