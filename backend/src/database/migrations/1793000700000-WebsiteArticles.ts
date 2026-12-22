import { MigrationInterface, QueryRunner } from 'typeorm';

/** Public website: news / articles table, and the new WEBSITE_MANAGE code for the preset "Administrator" role. */
export class WebsiteArticles1793000700000 implements MigrationInterface {
  name = 'WebsiteArticles1793000700000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "website_articles" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "slug" character varying(160) NOT NULL,
      "locale" character varying(8) NOT NULL,
      "title" character varying(200) NOT NULL,
      "excerpt" character varying(500),
      "content" text NOT NULL,
      "cover_image" text,
      "has_cover" boolean NOT NULL DEFAULT false,
      "is_published" boolean NOT NULL DEFAULT false,
      "published_at" TIMESTAMP WITH TIME ZONE,
      "created_by_id" uuid,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_website_articles" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_website_articles_slug" ON "website_articles" ("slug")`);
    await queryRunner.query(`CREATE INDEX "idx_website_articles_public" ON "website_articles" ("locale", "is_published", "published_at")`);
    await queryRunner.query(
      `ALTER TABLE "website_articles" ADD CONSTRAINT "FK_550b5a7cdb29870bed8f0b3fafc" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    // "Administrator" means "every permission": give it the new code too (a renamed / deleted preset is left alone).
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission")
       SELECT r."id", 'WEBSITE_MANAGE' FROM "roles" r WHERE lower(r."name") = 'administrator'
       ON CONFLICT DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission" = 'WEBSITE_MANAGE'`);
    await queryRunner.query(`DELETE FROM "user_permissions" WHERE "permission" = 'WEBSITE_MANAGE'`);
    await queryRunner.query(`DELETE FROM "system_settings" WHERE "key" = 'websiteContent'`);
    await queryRunner.query(`DROP TABLE "website_articles"`);
  }
}
