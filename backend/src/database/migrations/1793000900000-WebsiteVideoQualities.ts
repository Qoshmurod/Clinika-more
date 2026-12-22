import { MigrationInterface, QueryRunner } from 'typeorm';

/** Website video in several qualities: processing status / progress, the qualities made and the displayed size. */
export class WebsiteVideoQualities1793000900000 implements MigrationInterface {
  name = 'WebsiteVideoQualities1793000900000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "website_articles" ADD "video_status" character varying(16)`);
    await queryRunner.query(`ALTER TABLE "website_articles" ADD "video_progress" integer`);
    await queryRunner.query(`ALTER TABLE "website_articles" ADD "video_qualities" jsonb NOT NULL DEFAULT '[]'`);
    await queryRunner.query(`ALTER TABLE "website_articles" ADD "video_width" integer`);
    await queryRunner.query(`ALTER TABLE "website_articles" ADD "video_height" integer`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "website_articles" DROP COLUMN "video_height"`);
    await queryRunner.query(`ALTER TABLE "website_articles" DROP COLUMN "video_width"`);
    await queryRunner.query(`ALTER TABLE "website_articles" DROP COLUMN "video_qualities"`);
    await queryRunner.query(`ALTER TABLE "website_articles" DROP COLUMN "video_progress"`);
    await queryRunner.query(`ALTER TABLE "website_articles" DROP COLUMN "video_status"`);
  }
}
