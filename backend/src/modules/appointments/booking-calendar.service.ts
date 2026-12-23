import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Between, DataSource, EntityManager } from 'typeorm';
import { UserStatus } from '../../common/constants/enums';
import { fullName } from '../../common/utils/person.util';
import { dateInTz, startOfDayUtc } from '../../common/utils/time.util';
import { Doctor, WeekdayKey } from '../doctors/entities/doctor.entity';
import { DoctorService } from '../doctors/entities/doctor-service.entity';
import { SettingsService } from '../settings/settings.service';
import { freeSlots, MinuteRange, toMinutes, toTime, visitLength } from './domain/slots';
import { DoctorBookingSettings, DoctorScheduleException } from './entities/doctor-booking.entity';

const MINUTE_MS = 60_000;

export interface Slot {
  /** "HH:mm" in the clinic's timezone. */
  time: string;
  startsAt: Date;
}

export interface DaySlots {
  day: string;
  /** Reception hours, null = day off. */
  hours: { start: string; end: string } | null;
  lengthMinutes: number;
  slots: Slot[];
}

export interface BookableDoctor {
  id: string;
  branchId: string;
  name: string;
  specialty: string;
  roomNumber: string;
  online: boolean;
  slotMinutes: number;
  horizonDays: number;
  services: { id: string; name: string; nameRu: string | null; durationMinutes: number }[];
}

export const addDays = (day: string, days: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
/** ISO weekday of a calendar day, "1" = Monday. */
const weekdayOf = (day: string): WeekdayKey => String(new Date(`${day}T00:00:00Z`).getUTCDay() || 7) as WeekdayKey;
const range = (start: string | null, end: string | null): MinuteRange | null => (start && end ? { start: toMinutes(start), end: toMinutes(end) } : null);

/** Which doctors can be booked, and at what times. */
@Injectable()
export class BookingCalendarService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
  ) {}

  async doctors(filter: { online?: boolean } = {}): Promise<BookableDoctor[]> {
    const booking = await this.dataSource.getRepository(DoctorBookingSettings).find({ where: { enabled: true, ...(filter.online ? { online: true } : {}) } });
    if (!booking.length) return [];
    const byDoctor = new Map(booking.map((b) => [b.doctorId, b]));
    const doctors = await this.dataSource
      .getRepository(Doctor)
      .createQueryBuilder('d')
      .innerJoin('d.user', 'u')
      .addSelect(['u.id', 'u.firstName', 'u.lastName', 'u.middleName'])
      .leftJoinAndSelect('d.doctorServices', 'ds')
      .leftJoinAndSelect('ds.service', 's', 's.isActive')
      .where('d.id IN (:...ids) AND u.status = :active', { ids: [...byDoctor.keys()], active: UserStatus.ACTIVE })
      .orderBy('u.lastName')
      .addOrderBy('u.firstName')
      .getMany();
    return doctors.map((d) => {
      const b = byDoctor.get(d.id)!;
      return {
        id: d.id,
        branchId: d.branchId,
        name: fullName(d.user),
        specialty: d.specialty,
        roomNumber: d.roomNumber,
        online: b.online,
        slotMinutes: b.slotMinutes,
        horizonDays: b.horizonDays,
        services: (d.doctorServices ?? []).flatMap(({ service: s }) => (s ? [{ id: s.id, name: s.name, nameRu: s.nameRu, durationMinutes: s.durationMinutes }] : [])),
      };
    });
  }

  /** Free starts on each of `days` consecutive days from `from`, never past days or beyond the doctor's horizon. */
  async freeDays(
    doctorId: string,
    from: string,
    days: number,
    options: { serviceId?: string | null; exceptId?: string | null; manager?: EntityManager } = {},
  ): Promise<DaySlots[]> {
    const manager = options.manager ?? this.dataSource.manager;
    const doctor = await manager.getRepository(Doctor).findOne({ where: { id: doctorId }, relations: { user: true } });
    if (!doctor) throw new NotFoundException('Doctor not found');
    const booking = await manager.getRepository(DoctorBookingSettings).findOne({ where: { doctorId } });
    if (!booking?.enabled || doctor.user?.status !== UserStatus.ACTIVE) throw new BadRequestException('Booking is not switched on for this doctor');

    const lengthMinutes = visitLength(options.serviceId ? await this.serviceMinutes(manager, doctorId, options.serviceId) : null, booking.slotMinutes);
    const tz = await this.settings.getTimezone();
    const now = new Date();
    const today = dateInTz(tz, now);
    const last = addDays(today, booking.horizonDays);
    const to = addDays(from, days);
    const exceptions = new Map(
      (await manager.getRepository(DoctorScheduleException).find({ where: { doctorId, day: Between(from, to) } })).map((e) => [e.day, e]),
    );
    const busy = await manager.query<{ starts_at: Date; ends_at: Date }[]>(
      `SELECT starts_at, ends_at FROM appointments
        WHERE doctor_id = $1 AND status IN ('BOOKED', 'ARRIVED') AND starts_at < $3 AND ends_at > $2 AND id IS DISTINCT FROM $4`,
      [doctorId, startOfDayUtc(from, tz), startOfDayUtc(to, tz), options.exceptId ?? null],
    );

    return Array.from({ length: days }, (_, i) => {
      const day = addDays(from, i);
      const midnight = startOfDayUtc(day, tz).getTime();
      const minuteOf = (at: Date): number => (at.getTime() - midnight) / MINUTE_MS;
      const special = exceptions.get(day);
      const weekly = doctor.workSchedule?.[weekdayOf(day)];
      const hours = special ? range(special.startTime, special.endTime) : range(weekly?.start ?? null, weekly?.end ?? null);
      const open = day >= today && day <= last;
      const starts = freeSlots({
        hours: open ? hours : null,
        breakTime: range(booking.breakStart, booking.breakEnd),
        slotMinutes: booking.slotMinutes,
        lengthMinutes,
        busy: busy.map((b) => ({ start: minuteOf(b.starts_at), end: minuteOf(b.ends_at) })),
        notBefore: minuteOf(now),
      });
      return {
        day,
        hours: hours && { start: toTime(hours.start), end: toTime(hours.end) },
        lengthMinutes,
        slots: starts.map((m) => ({ time: toTime(m), startsAt: new Date(midnight + m * MINUTE_MS) })),
      };
    });
  }

  private async serviceMinutes(manager: EntityManager, doctorId: string, serviceId: string): Promise<number> {
    const link = await manager.getRepository(DoctorService).findOne({ where: { doctorId, serviceId }, relations: { service: true } });
    if (!link?.service?.isActive) throw new BadRequestException('The doctor does not provide this service');
    return link.service.durationMinutes;
  }
}
