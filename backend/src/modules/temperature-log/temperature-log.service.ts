import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { Between, DataSource, EntityManager, MoreThan } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { pickUserRef } from '../../common/utils/person.util';
import { dateInTz, formatDateTime, timeInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { ControlAlertsService } from '../control-alerts/control-alerts.service';
import { Equipment } from '../equipment/entities/equipment.entity';
import { Cell, dataRows, headerRows, monthLabel, sheetName, signature, titleRows } from '../lab-control/xlsx-layout';
import { SettingsService } from '../settings/settings.service';
import { addDays, daysBetween, isExpected, isOutOfLimits, limitsText, nextValidFrom, scheduleOn, SlotState, slotState, TemperatureShift } from './domain/temperature';
import { AddReadingDto, CorrectReadingDto, SaveTemperaturePointDto, TemperatureValueDto } from './dto/temperature.dto';
import { TemperaturePoint, TemperatureReading, TemperatureScheduleEntity } from './entities/temperature.entities';

type UserRef = { id: string; firstName: string; lastName: string } | null;
interface Now {
  tz: string;
  day: string;
  time: string;
}

export interface ReadingView {
  id: string;
  value: number | null;
  low: number | null;
  high: number | null;
  isLate: boolean;
  note: string | null;
  action: string | null;
  createdBy: UserRef;
  createdAt: Date;
  correctedAt: Date | null;
  correctReason: string | null;
}

export interface SlotView {
  day: string;
  shift: number;
  name: string;
  until: string;
  state: SlotState;
  reading: ReadingView | null;
}

export interface PointView {
  id: string;
  equipment: { id: string; name: string; inventoryNumber: string | null; location: string | null; status: string };
  name: string | null;
  isActive: boolean;
  /** The rules of the day asked for, otherwise the newest; `validFrom` in the future = not in force yet. */
  schedule: { validFrom: string; low: number | null; high: number | null; shifts: TemperatureShift[]; weekdays: number[] };
}

export interface MonthView {
  point: PointView;
  month: string;
  /** Rules of the month in force order, for the printed heading. */
  limits: { validFrom: string; text: string }[];
  days: { day: string; slots: SlotView[] }[];
  totals: { expected: number; measured: number; out: number; notMeasured: number; missed: number; min: number | null; max: number | null };
}

/** Readings of fridges, freezers and thermostats against the range the laboratory set, with missed ones in view. */
@Injectable()
export class TemperatureLogService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly alerts: ControlAlertsService,
  ) {}

  /** Every active point with the readings expected on a day. */
  async day(day?: string): Promise<{ day: string; today: string; points: (PointView & { slots: SlotView[] })[] }> {
    const now = await this.now();
    const target = day ?? now.day;
    const points = await this.points();
    const readings = await this.readings(target, target);
    return {
      day: target,
      today: now.day,
      points: points.map((p) => ({ ...this.present(p, now, target), slots: this.slotsOf(p, target, readings, now) })).filter((p) => p.isActive || p.slots.some((s) => s.reading)),
    };
  }

  /** All points, closed ones too, for the settings list. */
  async list(): Promise<PointView[]> {
    const now = await this.now();
    return (await this.points()).map((p) => this.present(p, now));
  }

  /** Missed readings, readings out of the range and unmeasured ones of a month, newest first. */
  async problems(month: string): Promise<(SlotView & { point: PointView })[]> {
    const now = await this.now();
    const [from, to] = monthRange(month);
    const until = to < now.day ? to : now.day;
    const readings = await this.readings(from, until);
    return (await this.points())
      .flatMap((p) => daysBetween(from, until).flatMap((day) => this.slotsOf(p, day, readings, now).map((s) => ({ ...s, point: this.present(p, now) }))))
      .filter((s) => s.state === 'MISSED' || s.state === 'OUT' || s.state === 'NOT_MEASURED')
      .sort((a, b) => b.day.localeCompare(a.day) || b.until.localeCompare(a.until));
  }

  async month(pointId: string, month: string): Promise<MonthView> {
    const [point] = await this.points(pointId);
    if (!point) throw new NotFoundException('Temperature point not found');
    const [from, to] = monthRange(month);
    return this.monthOf(point, month, await this.readings(from, to, pointId), await this.now());
  }

  async savePoint(id: string | null, dto: SaveTemperaturePointDto, user: AuthUser, meta: RequestMeta): Promise<PointView> {
    const low = dto.low ?? null;
    const high = dto.high ?? null;
    if (low == null && high == null) throw new BadRequestException('Enter at least one temperature limit');
    if (low != null && high != null && low > high) throw new BadRequestException('Range: the upper limit is below the lower one');
    const shifts = [...dto.shifts].sort((a, b) => a.until.localeCompare(b.until)).map(({ name, until }) => ({ name, until }));
    const weekdays = [...dto.weekdays].sort();
    const now = await this.now();
    const pointId = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(TemperaturePoint);
      const equipment = await manager.getRepository(Equipment).findOne({ where: { id: dto.equipmentId } });
      if (!equipment) throw new BadRequestException('Equipment not found');
      const old = id ? await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } }) : null;
      if (id && !old) throw new NotFoundException('Temperature point not found');
      if (old && old.equipmentId !== dto.equipmentId) throw new BadRequestException('The device of a point cannot be changed: add a new point');
      const fields = { equipmentId: dto.equipmentId, name: dto.name ?? null, closedOn: (dto.isActive ?? true) ? null : (old?.closedOn ?? now.day) };
      const saved = await repo.save(repo.create({ ...(old ?? {}), ...fields }));
      const schedules = manager.getRepository(TemperatureScheduleEntity);
      const newest = await schedules.findOne({ where: { pointId: saved.id }, order: { validFrom: 'DESC' } });
      const rules = { low, high, shifts, weekdays };
      // reopening after a pause also starts new rules, so that the pause does not turn into missed readings
      const reopened = !!old?.closedOn && old.closedOn < now.day && !fields.closedOn;
      if (!newest || reopened || !sameRules(newest, rules)) {
        const [last]: { day: string | null }[] = await manager.query(`SELECT max(day)::text AS day FROM temperature_readings WHERE point_id = $1`, [saved.id]);
        const validFrom = nextValidFrom(now.day, last.day);
        if (reopened && newest) {
          const pausedOn = old!.closedOn!;
          await schedules.delete({ pointId: saved.id, validFrom: MoreThan(pausedOn) }); // set while closed, never in force
          const { low, high, shifts } = newest;
          await schedules.upsert({ pointId: saved.id, validFrom: pausedOn, low, high, shifts, weekdays: [], createdById: user.id, createdAt: new Date() }, ['pointId', 'validFrom']);
        }
        await schedules.upsert({ pointId: saved.id, validFrom, ...rules, createdById: user.id, createdAt: new Date() }, ['pointId', 'validFrom']);
      }
      await this.log(manager, user, meta, old ? AuditAction.UPDATE : AuditAction.CREATE, 'TemperaturePoint', saved.id, `Temperature point saved: ${label(equipment.name, saved.name)}`, newest ? { low: newest.low, high: newest.high, shifts: newest.shifts, weekdays: newest.weekdays, closedOn: old?.closedOn } : undefined, { ...dto });
      return saved.id;
    });
    const [point] = await this.points(pointId);
    return this.present(point, now);
  }

  async addReading(pointId: string, dto: AddReadingDto, user: AuthUser, meta: RequestMeta): Promise<SlotView> {
    const now = await this.now();
    if (dto.day > now.day) throw new BadRequestException('The date is in the future');
    const id = await this.dataSource.transaction(async (manager) => {
      // the lock keeps a schedule change from slipping in between
      await manager.getRepository(TemperaturePoint).findOne({ where: { id: pointId }, lock: { mode: 'pessimistic_write' } });
      const [point] = await this.points(pointId, manager);
      if (!point) throw new NotFoundException('Temperature point not found');
      const schedule = scheduleOn(point.schedules!, dto.day);
      if (!isExpected(schedule, dto.day, point.closedOn) || !schedule.shifts[dto.shift]) throw new BadRequestException('No reading is planned for this time');
      const repo = manager.getRepository(TemperatureReading);
      if (await repo.exists({ where: { pointId, day: dto.day, shift: dto.shift } })) throw new ConflictException({ message: 'This reading is already entered', code: 'READING_EXISTS' });
      const { low, high } = schedule;
      const isLate = slotState(null, dto.day, schedule.shifts[dto.shift].until, now) === 'MISSED';
      const { identifiers } = await repo.insert({ pointId, day: dto.day, shift: dto.shift, low, high, isLate, ...this.judge(dto, { low, high }), createdById: user.id, createdAt: new Date() });
      const readingId = identifiers[0].id as string;
      await this.log(manager, user, meta, AuditAction.CREATE, 'TemperatureReading', readingId, `Temperature read: ${label(point.equipment!.name, point.name)}, ${dto.day}`, undefined, { ...dto });
      return readingId;
    });
    return this.slot(id, now, user, true);
  }

  async correct(id: string, dto: CorrectReadingDto, user: AuthUser, meta: RequestMeta): Promise<SlotView> {
    const wasOut = await this.dataSource.transaction(async (manager) => {
      const old = await this.lockReading(manager, id);
      const next = this.judge(dto, old);
      await manager.getRepository(TemperatureReading).update(id, { ...next, correctedAt: new Date(), correctReason: dto.reason });
      await this.log(manager, user, meta, AuditAction.UPDATE, 'TemperatureReading', id, `Temperature reading corrected: ${old.day}`, { value: old.value, note: old.note, action: old.action }, { ...dto });
      return old.isOut;
    });
    return this.slot(id, await this.now(), user, !wasOut);
  }

  async setAction(id: string, action: string, user: AuthUser, meta: RequestMeta): Promise<SlotView> {
    await this.dataSource.transaction(async (manager) => {
      const old = await this.lockReading(manager, id);
      if (!old.isOut) throw new BadRequestException('The reading is within its range');
      await manager.getRepository(TemperatureReading).update(id, { action });
      await this.log(manager, user, meta, AuditAction.UPDATE, 'TemperatureReading', id, `Action on a temperature reading: ${old.day}`, { action: old.action }, { action });
    });
    return this.slot(id, await this.now(), user, false);
  }

  /** The month as a printed journal: one sheet per point (or one point). */
  async exportXlsx(month: string, pointId: string | null, user: AuthUser, meta: RequestMeta): Promise<{ name: string; data: Buffer }> {
    const s = await this.settings.getAll();
    const now = await this.now();
    const [from, to] = monthRange(month);
    const readings = await this.readings(from, to, pointId ?? undefined);
    const months = (await this.points(pointId ?? undefined)).map((p) => this.monthOf(p, month, readings, now)).filter((m) => pointId || m.totals.expected);
    if (!months.length) throw new NotFoundException('Temperature point not found');
    const wb = new ExcelJS.Workbook();
    const used = new Set<string>();
    for (const m of months) {
      const ws = wb.addWorksheet(sheetName(label(m.point.equipment.name, m.point.name), used));
      ws.pageSetup = { orientation: 'portrait', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1 };
      const shifts = Math.max(1, ...m.days.map((d) => d.slots.length));
      const names = m.days.find((d) => d.slots.length === shifts)?.slots.map((x) => `${x.name} (${x.until} gacha)`) ?? [''];
      const head = [{ h: 'Sana', w: 12 }, ...names.flatMap((n) => [{ h: `${n}, °C`, w: 17 }, { h: 'Kim o‘lchadi', w: 20 }]), { h: 'Izoh va ko‘rilgan chora', w: 46 }];
      const device = [m.point.equipment.name, m.point.name, m.point.equipment.inventoryNumber && `inv. № ${m.point.equipment.inventoryNumber}`, m.point.equipment.location].filter(Boolean).join(', ');
      let row = titleRows(ws, head.length, s, `Harorat jurnali: ${device}`, `${monthLabel(month, true)}. Ruxsat etilgan: ${m.limits.map((l, i) => (i ? `${dot(l.validFrom)} dan ${l.text}` : l.text)).join('; ')}`, Number(month.slice(0, 4)));
      row = headerRows(ws, row, head, 1);
      const first = row;
      row = dataRows(
        ws,
        row,
        m.days.map(({ day, slots }): Cell[] => [
          dot(day),
          ...names.flatMap((_, i): Cell[] => {
            const slot = slots[i];
            if (!slot) return [null, null];
            const r = slot.reading;
            if (!r) return [slot.state === 'MISSED' ? 'o‘lchanmagan' : null, null];
            return [r.value ?? '—', r.createdBy ? `${r.createdBy.lastName} ${r.createdBy.firstName}` : ''];
          }),
          slots.map((x) => remarks(x, slots.length > 1, s.timezone)).filter(Boolean).join('; ') || null,
        ]),
        { formats: Object.fromEntries(names.map((_, i) => [1 + i * 2, '0.0'])) },
      );
      m.days.forEach(({ slots }, d) =>
        slots.forEach((x, i) => {
          if (x.state === 'OUT' || x.state === 'MISSED') ws.getRow(first + d).getCell(2 + i * 2).font = { bold: true, color: { argb: 'FFB91C1C' } };
        }),
      );
      for (let r = first; r < row; r++) ws.getRow(r).alignment = { vertical: 'top', wrapText: true };
      const t = m.totals;
      ws.getCell(row + 1, 1).value = `Jami: ${t.expected} ta o‘lchovdan ${t.measured} tasi bajarilgan, ${t.out} tasi chegaradan tashqarida, ${t.missed} tasi o‘tkazib yuborilgan${t.notMeasured ? `, ${t.notMeasured} tasi sababi bilan o‘lchanmagan` : ''}.`;
      signature(ws, row + 1, null);
    }
    await this.log(this.dataSource.manager, user, meta, AuditAction.EXPORT, 'TemperaturePoint', pointId, `Temperature log exported: ${month}`, undefined, { month, points: months.length });
    return { name: `harorat-jurnali-${month}.xlsx`, data: Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer) };
  }

  // ---- helpers ----

  private monthOf(point: TemperaturePoint, month: string, readings: Map<string, TemperatureReading>, now: Now): MonthView {
    const [from, to] = monthRange(month);
    const days = daysBetween(from, to).map((day) => ({ day, slots: this.slotsOf(point, day, readings, now) }));
    const slots = days.flatMap((d) => d.slots);
    const values = slots.map((x) => x.reading?.value).filter((v): v is number => v != null);
    const count = (state: SlotState) => slots.filter((x) => x.state === state).length;
    const start = scheduleOn(point.schedules!, from);
    const limits = point
      .schedules!.filter((x) => x.weekdays.length && (x === start || (x.validFrom > from && x.validFrom <= to)))
      .sort((a, b) => a.validFrom.localeCompare(b.validFrom))
      .map((x) => ({ validFrom: x.validFrom, text: limitsText(x) }))
      .filter((x, i, all) => !i || x.text !== all[i - 1].text);
    return {
      point: this.present(point, now),
      month,
      limits,
      days,
      totals: {
        expected: slots.filter((x) => x.state !== 'WAITING').length,
        measured: values.length,
        out: count('OUT'),
        notMeasured: count('NOT_MEASURED'),
        missed: count('MISSED'),
        min: values.length ? Math.min(...values) : null,
        max: values.length ? Math.max(...values) : null,
      },
    };
  }

  private slotsOf(point: TemperaturePoint, day: string, readings: Map<string, TemperatureReading>, now: Now): SlotView[] {
    const schedule = scheduleOn(point.schedules!, day);
    if (!schedule) return [];
    const expected = isExpected(schedule, day, point.closedOn);
    // times that had already passed when the log was started are not missed readings
    const startedAt = day === schedule.validFrom && !scheduleOn(point.schedules!, addDays(day, -1))?.weekdays.length && dateInTz(now.tz, schedule.createdAt) === day ? timeInTz(now.tz, schedule.createdAt) : null;
    return schedule.shifts
      .map(({ name, until }, shift): SlotView => {
        const r = readings.get(key(point.id, day, shift)) ?? null;
        return { day, shift, name, until, state: slotState(r, day, until, now), reading: r && presentReading(r) };
      })
      .filter((s) => s.reading || (expected && !(startedAt && s.state === 'MISSED' && s.until <= startedAt)));
  }

  /** With the rules of `day`, or the newest ones. */
  private present(p: TemperaturePoint, now: Now, day = LAST_DAY): PointView {
    const e = p.equipment!;
    const { validFrom, low, high, shifts, weekdays } = (scheduleOn(p.schedules!, day) ?? scheduleOn(p.schedules!, LAST_DAY))!;
    return {
      id: p.id,
      equipment: { id: e.id, name: e.name, inventoryNumber: e.inventoryNumber, location: e.location, status: e.status },
      name: p.name,
      isActive: !p.closedOn || p.closedOn > now.day,
      schedule: { validFrom, low, high, shifts, weekdays },
    };
  }

  private points(id?: string, manager: EntityManager = this.dataSource.manager): Promise<TemperaturePoint[]> {
    const qb = manager.getRepository(TemperaturePoint).createQueryBuilder('p').innerJoinAndSelect('p.equipment', 'e').innerJoinAndSelect('p.schedules', 's');
    if (id) qb.where('p.id = :id', { id });
    return qb.orderBy('e.name').addOrderBy('p.name', 'ASC', 'NULLS FIRST').addOrderBy('p.id').getMany();
  }

  private async readings(from: string, to: string, pointId?: string): Promise<Map<string, TemperatureReading>> {
    const rows = await this.dataSource.getRepository(TemperatureReading).find({ where: { day: Between(from, to), ...(pointId ? { pointId } : {}) }, relations: { createdBy: true } });
    return new Map(rows.map((r) => [key(r.pointId, r.day, r.shift), r]));
  }

  private async slot(readingId: string, now: Now, user: AuthUser, alertWhenOut: boolean): Promise<SlotView> {
    const r = await this.dataSource.getRepository(TemperatureReading).findOneOrFail({ where: { id: readingId }, relations: { createdBy: true } });
    const [point] = await this.points(r.pointId);
    const slot = this.slotsOf(point, r.day, new Map([[key(r.pointId, r.day, r.shift), r]]), now).find((s) => s.shift === r.shift)!;
    if (alertWhenOut && r.isOut) {
      this.alerts.notify(
        'TEMPERATURE_OUT',
        [
          { label: 'Uskuna', value: label(point.equipment!.name, point.name) },
          { label: 'Harorat', value: `${r.value} °C` },
          { label: 'Ruxsat etilgan', value: limitsText(r) },
          { label: 'Ko‘rilgan chora', value: r.action },
        ],
        user,
        true,
      );
    }
    return slot;
  }

  private judge(dto: TemperatureValueDto, limits: { low: number | null; high: number | null }) {
    const value = dto.value ?? null;
    if (value == null && !dto.note) throw new BadRequestException('Write why the temperature was not measured');
    const isOut = value != null && isOutOfLimits(value, limits);
    return { value, isOut, note: dto.note ?? null, action: isOut ? (dto.action ?? null) : null };
  }

  private async lockReading(manager: EntityManager, id: string): Promise<TemperatureReading> {
    const reading = await manager.getRepository(TemperatureReading).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!reading) throw new NotFoundException('Reading not found');
    return reading;
  }

  private async now(): Promise<Now> {
    const tz = await this.settings.getTimezone();
    return { tz, day: dateInTz(tz), time: timeInTz(tz) };
  }

  private log(manager: EntityManager, user: AuthUser, meta: RequestMeta, action: AuditAction, entity: string, entityId: string | null, description: string, oldValue?: Record<string, unknown>, newValue?: Record<string, unknown>): Promise<void> {
    return this.audit.log({ userId: user.id, action, module: AUDIT_MODULES.EQUIPMENT, entity, entityId, oldValue, newValue, description, meta }, manager);
  }
}

const LAST_DAY = '9999-12-31';
const key = (pointId: string, day: string, shift: number): string => `${pointId}|${day}|${shift}`;
const label = (equipment: string, point: string | null): string => (point ? `${equipment}, ${point}` : equipment);
const dot = (day: string): string => day.split('-').reverse().join('.');

const monthRange = (month: string): [string, string] => {
  const from = `${month}-01`;
  const next = addDays(from, 31).slice(0, 7);
  return [from, addDays(`${next}-01`, -1)];
};

const sameRules = (a: Pick<TemperatureScheduleEntity, 'low' | 'high' | 'shifts' | 'weekdays'>, b: Pick<TemperatureScheduleEntity, 'low' | 'high' | 'shifts' | 'weekdays'>): boolean =>
  a.low === b.low && a.high === b.high && a.weekdays.join() === b.weekdays.join() && a.shifts.map((s) => `${s.name}|${s.until}`).join('\n') === b.shifts.map((s) => `${s.name}|${s.until}`).join('\n');

const presentReading = (r: TemperatureReading): ReadingView => ({
  id: r.id,
  value: r.value,
  low: r.low,
  high: r.high,
  isLate: r.isLate,
  note: r.note,
  action: r.action,
  createdBy: pickUserRef(r.createdBy),
  createdAt: r.createdAt,
  correctedAt: r.correctedAt,
  correctReason: r.correctReason,
});

const remarks = ({ name, reading: r }: SlotView, named: boolean, tz: string): string => {
  if (!r) return '';
  const parts = [r.note, r.action && `chora: ${r.action}`, r.isLate && `${formatDateTime(r.createdAt, tz)} da yozilgan`, r.correctReason && `tuzatilgan: ${r.correctReason}`].filter(Boolean);
  return parts.length ? `${named ? `${name}: ` : ''}${parts.join(', ')}` : '';
};
