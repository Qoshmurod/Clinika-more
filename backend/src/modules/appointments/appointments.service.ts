import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Brackets, DataSource, EntityManager, SelectQueryBuilder } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike } from '../../common/dto/pagination-query.dto';
import { hasAnyPermission } from '../../common/permissions/effective-permissions';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { fullName, pickUserRef } from '../../common/utils/person.util';
import { isExclusionViolation } from '../../common/utils/pg-error.util';
import { phoneTail, samePhone } from '../../common/utils/phone.util';
import { dateInTz, dayRangeToUtc, formatDateTime, startOfDayUtc } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { Patient } from '../patients/entities/patient.entity';
import { SettingsService } from '../settings/settings.service';
import { AppointmentEvents } from './appointment.events';
import { BookingCalendarService } from './booking-calendar.service';
import { AppointmentQueryDto, CreateAppointmentDto, MoveAppointmentDto } from './dto/appointment.dto';
import { Appointment, AppointmentSource, AppointmentStatus } from './entities/appointment.entity';

export interface AppointmentView {
  id: string;
  branchId: string;
  startsAt: Date;
  endsAt: Date;
  status: AppointmentStatus;
  source: AppointmentSource;
  contactName: string;
  contactPhone: string;
  patient: Pick<Patient, 'id' | 'patientCode' | 'firstName' | 'lastName' | 'middleName' | 'birthDate'> | null;
  doctor: { id: string; name: string; specialty: string; roomNumber: string };
  service: { id: string; name: string } | null;
  note: string | null;
  cancelReason: string | null;
  confirmedAt: Date | null;
  createdBy: { id: string; firstName: string; lastName: string } | null;
  createdAt: Date;
}

/** Who makes the booking: a staff member, or (actor null) the patient in the Telegram bot. */
export interface BookingInput {
  doctorId: string;
  serviceId: string | null;
  startsAt: Date;
  patientId: string | null;
  contactName: string;
  contactPhone: string;
  note: string | null;
  source: AppointmentSource;
}

/** See every doctor's bookings; a plain doctor sees only their own. */
const READERS = ['APPOINTMENTS_VIEW', 'APPOINTMENTS_MANAGE'] as const;
const TIME_CONSTRAINT = 'ex_appointments_doctor_time';
const slotTaken = () => new ConflictException({ code: 'SLOT_TAKEN', message: 'This time is taken or outside reception hours' });

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly calendar: BookingCalendarService,
    private readonly events: AppointmentEvents,
  ) {}

  async findAll(query: AppointmentQueryDto, user: AuthUser): Promise<Paginated<AppointmentView>> {
    if (!hasAnyPermission(user, READERS)) {
      if (!user.doctorId) throw new ForbiddenException('No doctor profile');
      query.doctorId = user.doctorId;
    }
    const qb = this.viewQuery();
    const range = dayRangeToUtc(await this.settings.getTimezone(), query.dateFrom, query.dateTo);
    if (range.from) qb.andWhere('a.startsAt >= :from', { from: range.from });
    if (range.to) qb.andWhere('a.startsAt < :to', { to: range.to });
    if (query.doctorId) qb.andWhere('a.doctorId = :doctorId', { doctorId: query.doctorId });
    if (query.status?.length) qb.andWhere('a.status IN (:...status)', { status: query.status });
    if (query.search) {
      const s = `%${escapeLike(query.search)}%`;
      const digits = query.search.replace(/\D/g, '');
      qb.andWhere(
        new Brackets((w) => {
          w.where("a.contactName ILIKE :s ESCAPE '\\'", { s }).orWhere("p.patientCode ILIKE :s ESCAPE '\\'", { s });
          if (digits.length >= 3) w.orWhere("regexp_replace(a.contactPhone, '\\D', '', 'g') LIKE :d", { d: `%${digits}%` });
        }),
      );
    }
    const [rows, total] = await qb.orderBy('a.startsAt', 'ASC').addOrderBy('a.id', 'ASC').skip(query.skip).take(query.limit).getManyAndCount();
    return paginated(rows.map(present), total, query.page, query.limit);
  }

  async findOne(id: string): Promise<AppointmentView> {
    const row = await this.viewQuery().where('a.id = :id', { id }).getOne();
    if (!row) throw new NotFoundException('Appointment not found');
    return present(row);
  }

  async create(dto: CreateAppointmentDto, user: AuthUser, meta: RequestMeta): Promise<AppointmentView> {
    const patient = dto.patientId ? await this.dataSource.getRepository(Patient).findOne({ where: { id: dto.patientId } }) : null;
    if (dto.patientId && !patient) throw new BadRequestException('Patient not found');
    const contactPhone = dto.contactPhone ?? patient?.phone;
    if (!contactPhone) throw new BadRequestException('A phone number is needed');
    return this.book(
      {
        doctorId: dto.doctorId,
        serviceId: dto.serviceId ?? null,
        startsAt: new Date(dto.startsAt),
        patientId: patient?.id ?? null,
        contactName: patient ? fullName(patient) : dto.contactName!,
        contactPhone,
        note: dto.note ?? null,
        source: 'RECEPTION',
      },
      user.id,
      meta,
    );
  }

  /**
   * Books a free slot. The slot is checked against the calendar, then the database refuses an overlap. `guard` runs
   * first in the same transaction. A patient who books in the bot (no actor) is not told about their own booking.
   */
  async book(input: BookingInput, actorId: string | null, meta: RequestMeta | null, guard?: (manager: EntityManager) => Promise<void>): Promise<AppointmentView> {
    const id = await this.savingTime(async (manager) => {
      await guard?.(manager);
      return this.bookWithin(manager, input, actorId, meta);
    });
    if (actorId) this.events.emit({ id, kind: 'BOOKED' });
    return this.findOne(id);
  }

  async move(id: string, dto: MoveAppointmentDto, user: AuthUser, meta: RequestMeta): Promise<AppointmentView> {
    const startsAt = new Date(dto.startsAt);
    const moved = await this.savingTime(async (manager) => {
      const a = await this.lockBooked(manager, id);
      const before = { startsAt: a.startsAt, doctorId: a.doctorId, serviceId: a.serviceId, note: a.note };
      const serviceId = dto.serviceId ?? null;
      const timeChanged = a.startsAt.getTime() !== startsAt.getTime() || a.doctorId !== dto.doctorId;
      if (timeChanged || a.serviceId !== serviceId) {
        const length = await this.assertFree(manager, dto.doctorId, serviceId, startsAt, id);
        Object.assign(a, { doctorId: dto.doctorId, serviceId, startsAt, endsAt: new Date(startsAt.getTime() + length) });
      }
      if (timeChanged) a.confirmedAt = null;
      a.note = dto.note ?? null;
      await manager.getRepository(Appointment).save(a);
      await this.log(manager, user.id, AuditAction.UPDATE, a, before, 'moved', meta);
      return timeChanged;
    });
    if (moved) this.events.emit({ id, kind: 'MOVED' });
    return this.findOne(id);
  }

  async cancel(id: string, reason: string | null, user: AuthUser, meta: RequestMeta): Promise<AppointmentView> {
    await this.dataSource.transaction((manager) => this.close(manager, id, 'CANCELLED', reason, user.id, meta));
    this.events.emit({ id, kind: 'CANCELLED' });
    return this.findOne(id);
  }

  async noShow(id: string, user: AuthUser, meta: RequestMeta): Promise<AppointmentView> {
    await this.dataSource.transaction(async (manager) => {
      const a = await this.close(manager, id, 'NO_SHOW', null, user.id, meta);
      if (a.startsAt > new Date()) throw new BadRequestException('The appointment time has not come yet');
    });
    return this.findOne(id);
  }

  /** Coming bookings made for this (verified) phone number. */
  async upcomingByPhone(phone: string): Promise<AppointmentView[]> {
    const rows = await this.viewQuery()
      .where("a.status = 'BOOKED' AND a.startsAt > now() AND right(regexp_replace(a.contactPhone, '\\D', '', 'g'), 9) = :tail", { tail: phoneTail(phone) })
      .orderBy('a.startsAt', 'ASC')
      .take(20)
      .getMany();
    return rows.filter((a) => samePhone(a.contactPhone, phone)).map(present);
  }

  /** The patient's own cancel or "I will come". Null when it is not a coming booking of this phone number. */
  async answerByPhone(id: string, phone: string, answer: 'CONFIRM' | 'CANCEL'): Promise<AppointmentView | null> {
    if (!(await this.upcomingByPhone(phone)).some((a) => a.id === id)) return null;
    await this.dataSource.transaction(async (manager) => {
      if (answer === 'CANCEL') {
        await this.close(manager, id, 'CANCELLED', 'Bemor Telegram orqali bekor qildi', null, null);
        return;
      }
      const a = await this.lockBooked(manager, id);
      if (a.confirmedAt) return;
      a.confirmedAt = new Date();
      await manager.getRepository(Appointment).save(a);
      await this.log(manager, null, AuditAction.UPDATE, a, { confirmedAt: null }, 'confirmed by the patient', null);
    });
    return this.findOne(id);
  }

  /**
   * The patient came and is checked out (inside the checkout transaction, before its tickets are issued). A patient
   * already marked as absent may still come later the same day.
   */
  async arrive(
    manager: EntityManager,
    id: string,
    visit: { patientId: string; paymentId: string; today: string },
    user: AuthUser,
    meta: RequestMeta,
  ): Promise<void> {
    const repo = manager.getRepository(Appointment);
    const a = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!a) throw new NotFoundException('Appointment not found');
    if (a.status !== 'BOOKED' && a.status !== 'NO_SHOW') throw new ConflictException({ code: 'APPOINTMENT_CLOSED', message: 'The appointment is already closed' });
    if (dateInTz(await this.settings.getTimezone(), a.startsAt) !== visit.today) throw new BadRequestException('The appointment is for another day: move it to today first');
    if (a.patientId && a.patientId !== visit.patientId) throw new BadRequestException('The appointment belongs to another patient');
    const before = { status: a.status, patientId: a.patientId };
    Object.assign(a, { status: 'ARRIVED', patientId: visit.patientId, paymentId: visit.paymentId });
    await repo.save(a);
    await this.log(manager, user.id, AuditAction.UPDATE, a, before, 'arrived', meta);
  }

  /** Bookings of earlier days nobody closed become no-shows. */
  async closeMissed(): Promise<number> {
    const tz = await this.settings.getTimezone();
    const res = await this.dataSource
      .getRepository(Appointment)
      .createQueryBuilder()
      .update()
      .set({ status: 'NO_SHOW' })
      .where("status = 'BOOKED' AND ends_at < :today", { today: startOfDayUtc(dateInTz(tz), tz) })
      .execute();
    return res.affected ?? 0;
  }

  private async bookWithin(manager: EntityManager, input: BookingInput, actorId: string | null, meta: RequestMeta | null): Promise<string> {
    const length = await this.assertFree(manager, input.doctorId, input.serviceId, input.startsAt, null);
    const repo = manager.getRepository(Appointment);
    const a = await repo.save(repo.create({ ...input, endsAt: new Date(input.startsAt.getTime() + length), createdById: actorId }));
    await this.log(manager, actorId, AuditAction.CREATE, a, null, 'booked', meta);
    return a.id;
  }

  /** Visit length in ms when `startsAt` is one of the doctor's free starts; 409 SLOT_TAKEN otherwise. */
  private async assertFree(manager: EntityManager, doctorId: string, serviceId: string | null, startsAt: Date, exceptId: string | null): Promise<number> {
    const day = dateInTz(await this.settings.getTimezone(), startsAt);
    const [free] = await this.calendar.freeDays(doctorId, day, 1, { serviceId, exceptId, manager });
    if (!free.slots.some((s) => s.startsAt.getTime() === startsAt.getTime())) throw slotTaken();
    return free.lengthMinutes * 60_000;
  }

  /** Runs a transaction that sets a booked time; the overlap constraint (a concurrent booking) reads as "slot taken". */
  private async savingTime<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    try {
      return await this.dataSource.transaction(work);
    } catch (error) {
      if (isExclusionViolation(error, TIME_CONSTRAINT)) throw slotTaken();
      throw error;
    }
  }

  private async lockBooked(manager: EntityManager, id: string): Promise<Appointment> {
    const a = await manager.getRepository(Appointment).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!a) throw new NotFoundException('Appointment not found');
    if (a.status !== 'BOOKED') throw new ConflictException({ code: 'APPOINTMENT_CLOSED', message: 'The appointment is already closed' });
    return a;
  }

  private async close(
    manager: EntityManager,
    id: string,
    status: 'CANCELLED' | 'NO_SHOW',
    reason: string | null,
    actorId: string | null,
    meta: RequestMeta | null,
  ): Promise<Appointment> {
    const a = await this.lockBooked(manager, id);
    a.status = status;
    a.cancelReason = reason;
    await manager.getRepository(Appointment).save(a);
    await this.log(manager, actorId, status === 'CANCELLED' ? AuditAction.CANCEL : AuditAction.UPDATE, a, { status: 'BOOKED' }, status === 'CANCELLED' ? 'cancelled' : 'not attended', meta);
    return a;
  }

  private async log(manager: EntityManager, userId: string | null, action: AuditAction, a: Appointment, oldValue: object | null, what: string, meta: RequestMeta | null): Promise<void> {
    const { startsAt, doctorId, serviceId, patientId, contactName, status, source, note, cancelReason } = a;
    await this.audit.log(
      {
        userId,
        action,
        module: AUDIT_MODULES.APPOINTMENTS,
        entity: 'Appointment',
        entityId: a.id,
        oldValue,
        newValue: { startsAt, doctorId, serviceId, patientId, contactName, status, source, note, cancelReason },
        description: `Appointment ${what}: ${contactName}, ${formatDateTime(startsAt, await this.settings.getTimezone())}`,
        meta,
      },
      manager,
    );
  }

  private viewQuery(): SelectQueryBuilder<Appointment> {
    return this.dataSource
      .getRepository(Appointment)
      .createQueryBuilder('a')
      .innerJoinAndSelect('a.doctor', 'd')
      .innerJoin('d.user', 'du')
      .addSelect(['du.id', 'du.firstName', 'du.lastName', 'du.middleName'])
      .leftJoin('a.patient', 'p')
      .addSelect(['p.id', 'p.patientCode', 'p.firstName', 'p.lastName', 'p.middleName', 'p.birthDate'])
      .leftJoin('a.service', 's')
      .addSelect(['s.id', 's.name'])
      .leftJoin('a.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName']);
  }
}

const present = (a: Appointment): AppointmentView => ({
  id: a.id,
  branchId: a.branchId,
  startsAt: a.startsAt,
  endsAt: a.endsAt,
  status: a.status,
  source: a.source,
  contactName: a.contactName,
  contactPhone: a.contactPhone,
  patient: a.patient ?? null,
  doctor: { id: a.doctorId, name: fullName(a.doctor?.user), specialty: a.doctor!.specialty, roomNumber: a.doctor!.roomNumber },
  service: a.service ? { id: a.service.id, name: a.service.name } : null,
  note: a.note,
  cancelReason: a.cancelReason,
  confirmedAt: a.confirmedAt,
  createdBy: pickUserRef(a.createdBy),
  createdAt: a.createdAt,
});
