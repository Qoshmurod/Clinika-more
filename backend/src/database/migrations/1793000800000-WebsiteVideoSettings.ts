import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Website: article video (file on disk, metadata here), per-article expiry (deleted with cover and video when it passes)
 * and the WEBSITE_SETTINGS permission for the preset "Administrator" role.
 */
export class WebsiteVideoSettings1793000800000 implements MigrationInterface {
  name = 'WebsiteVideoSettings1793000800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "website_articles" ADD "has_video" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "website_articles" ADD "video_size" bigint`);
    await queryRunner.query(`ALTER TABLE "website_articles" ADD "video_duration" integer`);
    await queryRunner.query(`ALTER TABLE "website_articles" ADD "expires_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`CREATE INDEX "idx_website_articles_expires" ON "website_articles" ("expires_at") WHERE "expires_at" IS NOT NULL`);
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission")
       SELECT r."id", 'WEBSITE_SETTINGS' FROM "roles" r WHERE lower(r."name") = 'administrator'
       ON CONFLICT DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" = 'WEBSITE_SETTINGS'`);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" = 'WEBSITE_SETTINGS'`);
    await queryRunner.query(`DELETE FROM "system_settings" WHERE "key" = 'websiteSettings'`);
    await queryRunner.query(`DROP INDEX "idx_website_articles_expires"`);
    await queryRunner.query(`ALTER TABLE "website_articles" DROP COLUMN "expires_at"`);
    await queryRunner.query(`ALTER TABLE "website_articles" DROP COLUMN "video_duration"`);
    await queryRunner.query(`ALTER TABLE "website_articles" DROP COLUMN "video_size"`);
    await queryRunner.query(`ALTER TABLE "website_articles" DROP COLUMN "has_video"`);
  }
}
