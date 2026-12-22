import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Service packages: `service_packages` + `service_package_items`. `payment_items` gets two nullable columns
 * (`package_id`, `package_name`); existing payment lines keep null, so their amounts and reports do not change.
 */
export class ServicePackages1793003100000 implements MigrationInterface {
  name = 'ServicePackages1793003100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "service_packages" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "code" varchar(30) NOT NULL,
        "name" varchar(200) NOT NULL,
        "price" numeric(14,2) NOT NULL,
        "description" varchar(1000),
        "is_active" boolean NOT NULL DEFAULT true,
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_service_packages" PRIMARY KEY ("id"),
        CONSTRAINT "chk_service_packages_price" CHECK ("price" >= 0),
        CONSTRAINT "fk_service_packages_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_service_packages_code" ON "service_packages" (lower("code"))`);
    await queryRunner.query(`
      CREATE TABLE "service_package_items" (
        "package_id" uuid NOT NULL,
        "service_id" uuid NOT NULL,
        "sort_order" integer NOT NULL DEFAULT 0,
        CONSTRAINT "pk_service_package_items" PRIMARY KEY ("package_id", "service_id"),
        CONSTRAINT "fk_service_package_items_package" FOREIGN KEY ("package_id") REFERENCES "service_packages"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_service_package_items_service" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`CREATE INDEX "idx_service_package_items_service" ON "service_package_items" ("service_id")`);
    await queryRunner.query(`ALTER TABLE "payment_items" ADD COLUMN "package_id" uuid`);
    await queryRunner.query(`ALTER TABLE "payment_items" ADD COLUMN "package_name" varchar(200)`);
    await queryRunner.query(
      `ALTER TABLE "payment_items" ADD CONSTRAINT "fk_payment_items_package" FOREIGN KEY ("package_id") REFERENCES "service_packages"("id") ON DELETE SET NULL`,
    );
    await queryRunner.query(`CREATE INDEX "idx_payment_items_package" ON "payment_items" ("package_id") WHERE "package_id" IS NOT NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "idx_payment_items_package"`);
    await queryRunner.query(`ALTER TABLE "payment_items" DROP CONSTRAINT "fk_payment_items_package"`);
    await queryRunner.query(`ALTER TABLE "payment_items" DROP COLUMN "package_name"`);
    await queryRunner.query(`ALTER TABLE "payment_items" DROP COLUMN "package_id"`);
    await queryRunner.query(`DROP TABLE "service_package_items"`);
    await queryRunner.query(`DROP TABLE "service_packages"`);
  }
}
