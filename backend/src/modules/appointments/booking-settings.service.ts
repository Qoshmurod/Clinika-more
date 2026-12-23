import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, MoreThanOrEqual } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { dateInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService, diffObjects } from '../audit/audit.service';
import { Doctor } from '../doctors/entities/doctor.entity';
import { SettingsService } from '../settings/settings.service';
import { BookingSettingsDto, ScheduleExceptionDto } from './dto/appointment.dto';
import { DoctorBookingSettings, DoctorScheduleException } from './entities/doctor-booking.entity';

export interface BookingSettingsView {
  settings: Omit<DoctorBookingSettings, 'doctorId' | 'branchId' | 'updatedAt'>;
  /** From today on. */
  exceptions: DoctorScheduleException[];
}

const DEFAULTS: BookingSettingsView['settings'] = { enabled: false, online: false, slotMinutes: 20, breakStart: null, breakEnd: null, horizonDays: 30 };
const FIELDS = Object.keys(DEFAULTS);

/** How each doctor is booked: on / off, slot length, break, special days. */
@Injectable()
export class BookingSettingsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  async get(doctorId: string): Promise<BookingSettingsView> {
    await this.assertDoctor(doctorId);
    const row = await this.dataSource.getRepository(DoctorBookingSettings).findOne({ where: { doctorId } });
    const { enabled, online, slotMinutes, breakStart, breakEnd, horizonDays } = row ?? DEFAULTS;
    const today = dateInTz(await this.settings.getTimezone());
    const exceptions = await this.dataSource.getRepository(DoctorScheduleException).find({ where: { doctorId, day: MoreThanOrEqual(today) }, order: { day: 'ASC' } });
    return { settings: { enabled, online, slotMinutes, breakStart, breakEnd, horizonDays }, exceptions };
  }

  async save(doctorId: string, dto: BookingSettingsDto, user: AuthUser, meta: RequestMeta): Promise<BookingSettingsView> {
    const breakStart = dto.breakStart ?? null;
    const breakEnd = dto.breakEnd ?? null;
    if (!breakStart !== !breakEnd || (breakStart && breakEnd && breakStart >= breakEnd)) throw new BadRequestException('The break is not a valid time range');
    const before = (await this.get(doctorId)).settings;
    const next = { ...dto, breakStart, breakEnd };
    await this.dataSource.getRepository(DoctorBookingSettings).save({ doctorId, ...next });
    await this.log(doctorId, diffObjects(before, next, FIELDS), 'Appointment settings changed', user, meta);
    return this.get(doctorId);
  }

  /** Sets a special day. `affected`: bookings already made for that day which no longer fit; the reception moves them. */
  async setException(doctorId: string, dto: ScheduleExceptionDto, user: AuthUser, meta: RequestMeta): Promise<BookingSettingsView & { affected: number }> {
    const startTime = dto.startTime ?? null;
    const endTime = dto.endTime ?? null;
    if (!startTime !== !endTime || (startTime && endTime && startTime >= endTime)) throw new BadRequestException('The working hours are not a valid time range');
    const tz = await this.settings.getTimezone();
    if (dto.day < dateInTz(tz)) throw new BadRequestException('A past day cannot be changed');
    await this.assertDoctor(doctorId);
    await this.dataSource.getRepository(DoctorScheduleException).save({ doctorId, day: dto.day, startTime, endTime, note: dto.note ?? null });
    await this.log(doctorId, { oldValue: {}, newValue: { day: dto.day, startTime, endTime, note: dto.note ?? null } }, `Special day ${dto.day}`, user, meta);
    const [{ affected }] = await this.dataSource.query<{ affected: number }[]>(
      `SELECT count(*)::int AS affected FROM appointments
        WHERE doctor_id = $1 AND status = 'BOOKED' AND (starts_at AT TIME ZONE $3)::date = $2::date
          AND ($4::time IS NULL OR (starts_at AT TIME ZONE $3)::time < $4::time OR (ends_at AT TIME ZONE $3)::time > $5::time)`,
      [doctorId, dto.day, tz, startTime, endTime],
    );
    return { ...(await this.get(doctorId)), affected };
  }

  async removeException(doctorId: string, day: string, user: AuthUser, meta: RequestMeta): Promise<BookingSettingsView> {
    const res = await this.dataSource.getRepository(DoctorScheduleException).delete({ doctorId, day });
    if (res.affected) await this.log(doctorId, { oldValue: { day }, newValue: {} }, `Special day ${day} removed`, user, meta);
    return this.get(doctorId);
  }

  private async assertDoctor(doctorId: string): Promise<void> {
    if (!(await this.dataSource.getRepository(Doctor).exists({ where: { id: doctorId } }))) throw new NotFoundException('Doctor not found');
  }

  private log(doctorId: string, diff: { oldValue: object; newValue: object }, description: string, user: AuthUser, meta: RequestMeta): Promise<void> {
    return this.audit.log({ userId: user.id, action: AuditAction.UPDATE, module: AUDIT_MODULES.APPOINTMENTS, entity: 'Doctor', entityId: doctorId, ...diff, description, meta });
  }
}
