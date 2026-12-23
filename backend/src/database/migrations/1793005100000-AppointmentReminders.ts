import { MigrationInterface, QueryRunner } from 'typeorm';

/** Telegram reminders of a booking that are done, so that none goes out twice: `sent_at` null = not needed or not delivered. */
export class AppointmentReminders1793005100000 implements MigrationInterface {
  name = 'AppointmentReminders1793005100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // starts_at is part of the key: a moved booking is reminded of again
    await queryRunner.query(`
      CREATE TABLE "appointment_reminders" (
        "appointment_id" uuid NOT NULL,
        "kind" varchar(8) NOT NULL,
        "starts_at" timestamptz NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "sent_at" timestamptz,
        CONSTRAINT "pk_appointment_reminders" PRIMARY KEY ("appointment_id", "kind", "starts_at"),
        CONSTRAINT "chk_appointment_reminders_kind" CHECK ("kind" IN ('DAY', 'HOURS')),
        CONSTRAINT "fk_appointment_reminders_appointment" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE
      )`);
    // the bot looks bookings up by the caller's number
    await queryRunner.query(`CREATE INDEX "idx_appointments_phone_tail" ON "appointments" (right(regexp_replace("contact_phone", '\\D', '', 'g'), 9)) WHERE "status" = 'BOOKED'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "idx_appointments_phone_tail"`);
    await queryRunner.query(`DROP TABLE "appointment_reminders"`);
  }
}
