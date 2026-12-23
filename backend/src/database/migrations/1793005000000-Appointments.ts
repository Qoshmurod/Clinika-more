import { MigrationInterface, QueryRunner } from 'typeorm';

/** Advance appointments: booking settings and special days of a doctor, the bookings, and their time on the queue ticket. */
export class Appointments1793005000000 implements MigrationInterface {
  name = 'Appointments1793005000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // uuid equality inside a GiST exclusion constraint
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "btree_gist"`);
    await queryRunner.query(`
      CREATE TABLE "doctor_booking_settings" (
        "doctor_id" uuid NOT NULL,
        "enabled" boolean NOT NULL DEFAULT false,
        "online" boolean NOT NULL DEFAULT false,
        "slot_minutes" smallint NOT NULL DEFAULT 20,
        "break_start" varchar(5),
        "break_end" varchar(5),
        "horizon_days" smallint NOT NULL DEFAULT 30,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_doctor_booking_settings" PRIMARY KEY ("doctor_id"),
        CONSTRAINT "chk_doctor_booking_slot" CHECK ("slot_minutes" BETWEEN 5 AND 240),
        CONSTRAINT "chk_doctor_booking_horizon" CHECK ("horizon_days" BETWEEN 1 AND 180),
        CONSTRAINT "chk_doctor_booking_break" CHECK (("break_start" IS NULL AND "break_end" IS NULL) OR "break_start" < "break_end"),
        CONSTRAINT "fk_doctor_booking_doctor" FOREIGN KEY ("doctor_id") REFERENCES "doctors"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`
      CREATE TABLE "doctor_schedule_exceptions" (
        "doctor_id" uuid NOT NULL,
        "day" date NOT NULL,
        "start_time" varchar(5),
        "end_time" varchar(5),
        "note" varchar(200),
        CONSTRAINT "pk_doctor_schedule_exceptions" PRIMARY KEY ("doctor_id", "day"),
        CONSTRAINT "chk_doctor_schedule_exceptions_hours" CHECK (("start_time" IS NULL AND "end_time" IS NULL) OR "start_time" < "end_time"),
        CONSTRAINT "fk_doctor_schedule_exceptions_doctor" FOREIGN KEY ("doctor_id") REFERENCES "doctors"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`
      CREATE TABLE "appointments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "doctor_id" uuid NOT NULL,
        "service_id" uuid,
        "patient_id" uuid,
        "contact_name" varchar(200) NOT NULL,
        "contact_phone" varchar(32) NOT NULL,
        "starts_at" timestamptz NOT NULL,
        "ends_at" timestamptz NOT NULL,
        "status" varchar(12) NOT NULL DEFAULT 'BOOKED',
        "source" varchar(12) NOT NULL DEFAULT 'RECEPTION',
        "note" varchar(500),
        "cancel_reason" varchar(300),
        "confirmed_at" timestamptz,
        "payment_id" uuid,
        "created_by_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_appointments" PRIMARY KEY ("id"),
        CONSTRAINT "chk_appointments_time" CHECK ("ends_at" > "starts_at"),
        CONSTRAINT "chk_appointments_status" CHECK ("status" IN ('BOOKED', 'ARRIVED', 'NO_SHOW', 'CANCELLED')),
        CONSTRAINT "chk_appointments_source" CHECK ("source" IN ('RECEPTION', 'TELEGRAM')),
        CONSTRAINT "ex_appointments_doctor_time" EXCLUDE USING gist ("doctor_id" WITH =, tstzrange("starts_at", "ends_at") WITH &&)
          WHERE ("status" = 'BOOKED'),
        CONSTRAINT "fk_appointments_doctor" FOREIGN KEY ("doctor_id") REFERENCES "doctors"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_appointments_service" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_appointments_patient" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_appointments_payment" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL,
        CONSTRAINT "fk_appointments_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_appointments_starts" ON "appointments" ("starts_at")`);
    await queryRunner.query(`CREATE INDEX "idx_appointments_patient" ON "appointments" ("patient_id")`);
    await queryRunner.query(`CREATE INDEX "idx_appointments_payment" ON "appointments" ("payment_id")`);
    await queryRunner.query(`ALTER TABLE "queue_tickets" ADD "appointment_at" timestamptz`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "queue_tickets" DROP COLUMN "appointment_at"`);
    await queryRunner.query(`DROP TABLE "appointments"`);
    await queryRunner.query(`DROP TABLE "doctor_schedule_exceptions"`);
    await queryRunner.query(`DROP TABLE "doctor_booking_settings"`);
  }
}
