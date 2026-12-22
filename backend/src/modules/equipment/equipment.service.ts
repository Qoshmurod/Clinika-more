import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike, resolveSort } from '../../common/dto/pagination-query.dto';
import { TelegramNotifier } from '../../common/notifications/telegram-notifier';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { pickUserRef } from '../../common/utils/person.util';
import { dateInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { Department } from '../departments/entities/department.entity';
import { SettingsService } from '../settings/settings.service';
import { alertNeeded, DueLevel, dueLevel, nextDue } from './domain/due-dates';
import { CreateEquipmentDto, CreateEquipmentEventDto, EquipmentQueryDto, UpdateEquipmentDto } from './dto/equipment.dto';
import { EquipmentEvent } from './entities/equipment-event.entity';
import { Equipment } from './entities/equipment.entity';

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface EquipmentView extends Omit<Equipment, 'department' | 'createdBy' | 'createdById' | 'verificationAlert' | 'serviceAlert'> {
  department: { id: string; name: string } | null;
  verificationLevel: DueLevel;
  serviceLevel: DueLevel;
  createdBy: UserRef;
}

export interface EquipmentEventView extends Omit<EquipmentEvent, 'equipment' | 'createdBy' | 'createdById'> {
  createdBy: UserRef;
}

export interface EquipmentSummary {
  total: number;
  /** Active devices with verification or service due within the alert window / overdue. */
  soon: number;
  overdue: number;
  repair: number;
}

const SORTS = { name: 'e.name', nextVerificationOn: 'e.nextVerificationOn', nextServiceOn: 'e.nextServiceOn', createdAt: 'e.createdAt' };
const TEXT_FIELDS = ['name', 'model', 'manufacturer', 'serialNumber', 'inventoryNumber', 'location', 'note'] as const;
const day = (v: string | null | undefined): string | null => (v ? v.slice(0, 10) : null);
const dots = (d: string): string => d.split('-').reverse().join('.');

export const equipmentAlertText = (e: Pick<Equipment, 'name' | 'model' | 'inventoryNumber'>, kind: 'verification' | 'service', dueOn: string, level: DueLevel): string => {
  const what = kind === 'verification' ? 'metrologik tekshiruv (qiyoslash)' : 'texnik xizmat';
  const device = [e.name, e.model, e.inventoryNumber ? `inv. ${e.inventoryNumber}` : null].filter(Boolean).join(', ');
  return level === 2
    ? `⛔ «${device}»: ${what} muddati o‘tgan (${dots(dueOn)}).\nNatijalar ishonchliligi uchun uskunani tekshiruvdan o‘tkazing.`
    : `⚠️ «${device}»: ${what} muddati yaqinlashdi — ${dots(dueOn)}.`;
};

/** Lab equipment register: verification and service due dates, the device log and due-date alerts. */
@Injectable()
export class EquipmentService {
  private readonly logger = new Logger('Equipment');

  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly telegram: TelegramNotifier,
  ) {}

  private async context(): Promise<{ today: string; soonDays: number }> {
    const s = await this.settings.getAll();
    return { today: dateInTz(s.timezone), soonDays: s.equipmentAlertDays };
  }

  private present(e: Equipment, today: string, soonDays: number): EquipmentView {
    const { department, createdBy, createdById: _c, verificationAlert: _v, serviceAlert: _s, ...rest } = e;
    const active = e.status !== 'DECOMMISSIONED';
    return {
      ...rest,
      department: department ? { id: department.id, name: department.name } : null,
      verificationLevel: active ? dueLevel(e.nextVerificationOn, today, soonDays) : 0,
      serviceLevel: active ? dueLevel(e.nextServiceOn, today, soonDays) : 0,
      createdBy: pickUserRef(createdBy),
    };
  }

  async findAll(query: EquipmentQueryDto): Promise<Paginated<EquipmentView>> {
    const { today, soonDays } = await this.context();
    const soonLimit = addDays(today, soonDays);
    const qb = this.dataSource
      .getRepository(Equipment)
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.department', 'd')
      .leftJoin('e.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName']);
    if (query.status) qb.andWhere('e.status = :status', { status: query.status });
    else qb.andWhere("e.status <> 'DECOMMISSIONED'");
    if (query.departmentId) qb.andWhere('e.departmentId = :departmentId', { departmentId: query.departmentId });
    if (query.due === 'overdue') qb.andWhere('(e.nextVerificationOn < :today OR e.nextServiceOn < :today)', { today });
    if (query.due === 'soon') qb.andWhere('((e.nextVerificationOn >= :today AND e.nextVerificationOn <= :soon) OR (e.nextServiceOn >= :today AND e.nextServiceOn <= :soon))', { today, soon: soonLimit });
    if (query.due === 'any') qb.andWhere('(e.nextVerificationOn <= :soon OR e.nextServiceOn <= :soon)', { soon: soonLimit });
    if (query.search) {
      qb.andWhere(
        "(e.name ILIKE :s ESCAPE '\\' OR e.model ILIKE :s ESCAPE '\\' OR e.serialNumber ILIKE :s ESCAPE '\\' OR e.inventoryNumber ILIKE :s ESCAPE '\\')",
        { s: `%${escapeLike(query.search)}%` },
      );
    }
    qb.orderBy(resolveSort(query.sortBy, SORTS, 'name'), query.sortBy ? query.sortOrder : 'ASC', 'NULLS LAST').addOrderBy('e.id').skip(query.skip).take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    return paginated(rows.map((e) => this.present(e, today, soonDays)), total, query.page, query.limit);
  }

  async summary(): Promise<EquipmentSummary> {
    const { today, soonDays } = await this.context();
    const [row] = await this.dataSource.query<EquipmentSummary[]>(
      `SELECT count(*) FILTER (WHERE status <> 'DECOMMISSIONED')::int AS total,
              count(*) FILTER (WHERE status <> 'DECOMMISSIONED' AND (next_verification_on < $1 OR next_service_on < $1))::int AS overdue,
              count(*) FILTER (WHERE status <> 'DECOMMISSIONED' AND NOT (coalesce(next_verification_on, 'infinity') < $1 OR coalesce(next_service_on, 'infinity') < $1)
                                AND (next_verification_on <= $2 OR next_service_on <= $2))::int AS soon,
              count(*) FILTER (WHERE status = 'REPAIR')::int AS repair
         FROM equipment`,
      [today, addDays(today, soonDays)],
    );
    return row;
  }

  async findOne(id: string): Promise<EquipmentView> {
    const { today, soonDays } = await this.context();
    const e = await this.dataSource.getRepository(Equipment).findOne({ where: { id }, relations: { department: true, createdBy: true } });
    if (!e) throw new NotFoundException('Equipment not found');
    return this.present(e, today, soonDays);
  }

  async events(id: string): Promise<EquipmentEventView[]> {
    await this.findOne(id);
    const rows = await this.dataSource
      .getRepository(EquipmentEvent)
      .createQueryBuilder('ev')
      .leftJoin('ev.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .where('ev.equipmentId = :id', { id })
      .orderBy('ev.doneOn', 'DESC')
      .addOrderBy('ev.createdAt', 'DESC')
      .take(500)
      .getMany();
    return rows.map(({ createdBy, createdById: _c, equipment: _e, ...ev }) => ({ ...ev, createdBy: pickUserRef(createdBy) }));
  }

  async create(dto: CreateEquipmentDto, user: AuthUser, meta: RequestMeta): Promise<EquipmentView> {
    const id = await this.dataSource.transaction(async (manager) => {
      const department = await this.department(manager, dto.departmentId ?? null);
      const repo = manager.getRepository(Equipment);
      const draft = repo.create({
        name: dto.name,
        model: dto.model ?? null,
        manufacturer: dto.manufacturer ?? null,
        serialNumber: dto.serialNumber ?? null,
        inventoryNumber: dto.inventoryNumber ?? null,
        departmentId: department?.id ?? null,
        location: dto.location ?? null,
        commissionedOn: day(dto.commissionedOn),
        status: dto.status ?? 'ACTIVE',
        verificationIntervalMonths: dto.verificationIntervalMonths ?? null,
        lastVerifiedOn: day(dto.lastVerifiedOn),
        serviceIntervalMonths: dto.serviceIntervalMonths ?? null,
        lastServicedOn: day(dto.lastServicedOn),
        note: dto.note ?? null,
        createdById: user.id,
      });
      draft.nextVerificationOn = day(dto.nextVerificationOn) ?? (draft.lastVerifiedOn ? nextDue(draft.lastVerifiedOn, draft.verificationIntervalMonths) : null);
      draft.nextServiceOn = day(dto.nextServiceOn) ?? (draft.lastServicedOn ? nextDue(draft.lastServicedOn, draft.serviceIntervalMonths) : null);
      const saved = await repo.save(draft);
      await this.audit.log(
        { userId: user.id, action: AuditAction.CREATE, module: AUDIT_MODULES.EQUIPMENT, entity: 'Equipment', entityId: saved.id, newValue: { ...dto }, description: `Equipment added: ${saved.name}`, meta },
        manager,
      );
      return saved.id;
    });
    await this.checkDueDates([id]);
    return this.findOne(id);
  }

  async update(id: string, dto: UpdateEquipmentDto, user: AuthUser, meta: RequestMeta): Promise<EquipmentView> {
    await this.dataSource.transaction(async (manager) => {
      const e = await manager.getRepository(Equipment).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!e) throw new NotFoundException('Equipment not found');
      const patch: Partial<Equipment> = {};
      for (const f of TEXT_FIELDS) if (dto[f] !== undefined) (patch as Record<string, unknown>)[f] = dto[f];
      if (dto.departmentId !== undefined) patch.departmentId = (await this.department(manager, dto.departmentId))?.id ?? null;
      if (dto.commissionedOn !== undefined) patch.commissionedOn = day(dto.commissionedOn);
      if (dto.status !== undefined) patch.status = dto.status;
      if (dto.verificationIntervalMonths !== undefined) patch.verificationIntervalMonths = dto.verificationIntervalMonths;
      if (dto.serviceIntervalMonths !== undefined) patch.serviceIntervalMonths = dto.serviceIntervalMonths;
      if (dto.lastVerifiedOn !== undefined) patch.lastVerifiedOn = day(dto.lastVerifiedOn);
      if (dto.lastServicedOn !== undefined) patch.lastServicedOn = day(dto.lastServicedOn);
      const next = { ...e, ...patch };
      if (dto.nextVerificationOn !== undefined) patch.nextVerificationOn = day(dto.nextVerificationOn);
      else if (dto.lastVerifiedOn !== undefined || dto.verificationIntervalMonths !== undefined) {
        patch.nextVerificationOn = next.lastVerifiedOn ? nextDue(next.lastVerifiedOn, next.verificationIntervalMonths) : e.nextVerificationOn;
      }
      if (dto.nextServiceOn !== undefined) patch.nextServiceOn = day(dto.nextServiceOn);
      else if (dto.lastServicedOn !== undefined || dto.serviceIntervalMonths !== undefined) {
        patch.nextServiceOn = next.lastServicedOn ? nextDue(next.lastServicedOn, next.serviceIntervalMonths) : e.nextServiceOn;
      }
      if (!Object.keys(patch).length) return;
      await manager.getRepository(Equipment).update(id, patch);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.EQUIPMENT,
          entity: 'Equipment',
          entityId: id,
          oldValue: Object.fromEntries(Object.keys(patch).map((k) => [k, (e as unknown as Record<string, unknown>)[k]])),
          newValue: patch,
          description: `Equipment updated: ${next.name}`,
          meta,
        },
        manager,
      );
    });
    await this.checkDueDates([id]);
    return this.findOne(id);
  }

  /** Logs a verification / service / repair / note; a verification or service moves the next due date. */
  async addEvent(id: string, dto: CreateEquipmentEventDto, user: AuthUser, meta: RequestMeta): Promise<EquipmentEventView> {
    const { today } = await this.context();
    const doneOn = dto.doneOn.slice(0, 10);
    if (doneOn > today) throw new BadRequestException('The date is in the future');
    const eventId = await this.dataSource.transaction(async (manager) => {
      const e = await manager.getRepository(Equipment).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!e) throw new NotFoundException('Equipment not found');
      const repo = manager.getRepository(EquipmentEvent);
      const ev = await repo.save(
        repo.create({
          equipmentId: id,
          type: dto.type,
          doneOn,
          validUntil: dto.type === 'VERIFICATION' ? day(dto.validUntil) : null,
          documentNumber: dto.documentNumber ?? null,
          performedBy: dto.performedBy ?? null,
          cost: dto.cost ?? null,
          note: dto.note ?? null,
          createdById: user.id,
        }),
      );
      // only a newer verification / service moves the dates (an older one entered late is just logged)
      if (dto.type === 'VERIFICATION' && (!e.lastVerifiedOn || doneOn >= e.lastVerifiedOn)) {
        await manager.getRepository(Equipment).update(id, { lastVerifiedOn: doneOn, nextVerificationOn: nextDue(doneOn, e.verificationIntervalMonths, dto.validUntil) });
      }
      if (dto.type === 'SERVICE' && (!e.lastServicedOn || doneOn >= e.lastServicedOn)) {
        await manager.getRepository(Equipment).update(id, { lastServicedOn: doneOn, nextServiceOn: nextDue(doneOn, e.serviceIntervalMonths) });
      }
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.CREATE,
          module: AUDIT_MODULES.EQUIPMENT,
          entity: 'EquipmentEvent',
          entityId: ev.id,
          newValue: { equipment: e.name, ...dto },
          description: `Equipment ${dto.type.toLowerCase()}: ${e.name} (${doneOn})`,
          meta,
        },
        manager,
      );
      return ev.id;
    });
    await this.checkDueDates([id]);
    return (await this.events(id)).find((ev) => ev.id === eventId)!;
  }

  /**
   * Compares each device's verification and service dates with the last alert: a rise (due soon → overdue) sends one
   * Telegram message to the admin chat; a fall (new verification) only lowers the stored level. Conditional UPDATE, so
   * two runs never send the same alert.
   */
  async checkDueDates(ids?: string[]): Promise<number> {
    const { today, soonDays } = await this.context();
    const qb = this.dataSource.getRepository(Equipment).createQueryBuilder('e').where("e.status <> 'DECOMMISSIONED'");
    if (ids?.length) qb.andWhere('e.id IN (:...ids)', { ids });
    const rows = await qb.getMany();
    let sent = 0;
    for (const e of rows) {
      for (const kind of ['verification', 'service'] as const) {
        const dueOn = kind === 'verification' ? e.nextVerificationOn : e.nextServiceOn;
        const column = kind === 'verification' ? 'verification_alert' : 'service_alert';
        const alerted = kind === 'verification' ? e.verificationAlert : e.serviceAlert;
        const level = dueLevel(dueOn, today, soonDays);
        if (level === alerted) continue;
        const res = await this.dataSource.query(`UPDATE equipment SET ${column} = $1 WHERE id = $2 AND ${column} = $3`, [level, e.id, alerted]);
        const changed = Array.isArray(res) ? Number(res[1] ?? 0) : 0;
        if (changed && alertNeeded(level, alerted) && dueOn) {
          if (await this.telegram.send(equipmentAlertText(e, kind, dueOn, level))) sent += 1;
        }
      }
    }
    return sent;
  }

  private async department(manager: EntityManager, id: string | null): Promise<Department | null> {
    if (!id) return null;
    const d = await manager.getRepository(Department).findOne({ where: { id } });
    if (!d) throw new BadRequestException('Department not found');
    return d;
  }
}

const addDays = (day: string, days: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

