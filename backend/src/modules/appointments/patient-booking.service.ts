import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { phoneTail } from '../../common/utils/phone.util';
import { AppointmentsService, AppointmentView } from './appointments.service';
import { DoctorBookingSettings } from './entities/doctor-booking.entity';

/** Bookings one phone number may hold at a time through the bot, so that nobody fills a doctor's day alone. */
export const MAX_ONLINE_BOOKINGS = 3;

export type ReminderKind = 'DAY' | 'HOURS';
export const REMINDER_HOURS: Record<ReminderKind, number> = { DAY: 24, HOURS: 2 };

export interface DueReminder {
  id: string;
  kind: ReminderKind;
  startsAt: Date;
}

const PHONE_TAIL_SQL = "right(regexp_replace(a.contact_phone, '\\D', '', 'g'), 9)";

/** What a patient does with bookings on their own (Telegram bot). The phone is always one Telegram has verified. */
@Injectable()
export class PatientBookingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly appointments: AppointmentsService,
  ) {}

  /** 409 TOO_MANY_BOOKINGS, 409 SLOT_TAKEN; 400 when the doctor is not open for online booking. */
  book(input: { doctorId: string; startsAt: Date; phone: string; patientId: string | null; name: string }): Promise<AppointmentView> {
    const { doctorId, startsAt, phone, patientId, name } = input;
    return this.appointments.book(
      { doctorId, startsAt, patientId, contactName: name, contactPhone: phone, serviceId: null, note: null, source: 'TELEGRAM' },
      null,
      null,
      (manager) => this.assertAllowed(manager, doctorId, phone),
    );
  }

  /** Reminders whose time has come, for bookings somebody with the bot can be told about. */
  due(now = new Date()): Promise<DueReminder[]> {
    // the last reminder wins when both are open (the bot was off for a day)
    return this.dataSource.query<DueReminder[]>(
      `SELECT a.id, k.kind, a.starts_at AS "startsAt"
         FROM appointments a
        CROSS JOIN LATERAL (SELECT CASE WHEN a.starts_at <= $1::timestamptz + make_interval(hours => $3) THEN 'HOURS' ELSE 'DAY' END AS kind) k
        WHERE a.status = 'BOOKED' AND a.starts_at > $1 AND a.starts_at <= $1::timestamptz + make_interval(hours => $2)
          AND NOT EXISTS (SELECT 1 FROM appointment_reminders r WHERE r.appointment_id = a.id AND r.kind = k.kind AND r.starts_at = a.starts_at)
          AND EXISTS (SELECT 1 FROM telegram_chats c WHERE c.is_active AND c.phone_tail = ${PHONE_TAIL_SQL})
        ORDER BY a.starts_at LIMIT 200`,
      [now, REMINDER_HOURS.DAY, REMINDER_HOURS.HOURS],
    );
  }

  /** Marks a reminder as handled; false when it already was. */
  async claim(r: DueReminder): Promise<boolean> {
    const rows = await this.dataSource.query<unknown[]>(
      `INSERT INTO appointment_reminders (appointment_id, kind, starts_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING appointment_id`,
      [r.id, r.kind, r.startsAt],
    );
    return rows.length > 0;
  }

  /** Other channels (SMS) leave out a patient who got the reminder in Telegram. */
  async markSent(r: DueReminder): Promise<void> {
    await this.dataSource.query('UPDATE appointment_reminders SET sent_at = now() WHERE appointment_id = $1 AND kind = $2 AND starts_at = $3', [r.id, r.kind, r.startsAt]);
  }

  /** The patient has just been told the time: reminders whose moment has already passed are not needed. */
  async skipPassed(a: { id: string; startsAt: Date }, now = Date.now()): Promise<void> {
    for (const [kind, hours] of Object.entries(REMINDER_HOURS) as [ReminderKind, number][]) {
      if (a.startsAt.getTime() - now <= hours * 3_600_000) await this.claim({ id: a.id, kind, startsAt: a.startsAt });
    }
  }

  private async assertAllowed(manager: EntityManager, doctorId: string, phone: string): Promise<void> {
    const settings = await manager.getRepository(DoctorBookingSettings).findOne({ where: { doctorId } });
    if (!settings?.online) throw new BadRequestException('Booking is not switched on for this doctor');
    const tail = phoneTail(phone);
    // two quick taps must not pass the limit together
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`booking:${tail}`]);
    const [{ n }] = await manager.query<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM appointments a WHERE a.status = 'BOOKED' AND a.source = 'TELEGRAM' AND a.starts_at > now() AND ${PHONE_TAIL_SQL} = $1`,
      [tail],
    );
    if (n >= MAX_ONLINE_BOOKINGS) throw new ConflictException({ code: 'TOO_MANY_BOOKINGS', message: 'This number already has the most bookings allowed' });
  }
}
