import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Website: a gallery of pictures per article. Only the list (id, size, caption) is stored here; the files are on
 * disk next to the videos. Adds one column with an empty list — existing data is not touched.
 */
export class WebsiteArticleImages1793002400000 implements MigrationInterface {
  name = 'WebsiteArticleImages1793002400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "website_articles" ADD COLUMN IF NOT EXISTS "images" jsonb NOT NULL DEFAULT '[]'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "website_articles" DROP COLUMN IF EXISTS "images"`);
  }
}
