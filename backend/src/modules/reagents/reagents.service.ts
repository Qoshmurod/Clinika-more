import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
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
import { SettingsService } from '../settings/settings.service';
import { Department } from '../departments/entities/department.entity';
import { daysLeft, EXPIRY_SOON_DAYS, expiryLevel, fefoConsume } from './domain/lots';
import { applyMovement, StockLevel, stockAlertToSend, stockLevel } from './domain/stock-level';
import { CreateReagentDto, ExpiringQueryDto, ReagentMovementDto, ReagentMovementQueryDto, ReagentQueryDto, UpdateReagentDto } from './dto/reagent.dto';
import { ReagentMovement, ReagentMovementSource, ReagentMovementType } from './entities/reagent-movement.entity';
import { ReagentLot } from './entities/reagent-lot.entity';
import { Reagent } from './entities/reagent.entity';

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface ReagentView {
  id: string;
  name: string;
  unit: string;
  department: { id: string; name: string; code: string } | null;
  quantity: number;
  minQuantity: number;
  /** 0 ok, 1 at or below the minimum, 2 out of stock. */
  level: StockLevel;
  note: string | null;
  isActive: boolean;
  /** Earliest expiry of a batch still in stock (YYYY-MM-DD), null when no batch has a date. */
  nextExpiry: string | null;
  createdBy: UserRef;
  createdAt: Date;
  updatedAt: Date;
}

export interface ReagentLotView {
  id: string;
  lotNumber: string | null;
  expiresOn: string;
  receivedQty: number;
  remainingQty: number;
  /** 0 fine, 1 expires within 30 days, 2 expired */
  level: 0 | 1 | 2;
  daysLeft: number;
  createdBy: UserRef;
  createdAt: Date;
}

export interface ExpiringLotView extends ReagentLotView {
  reagent: { id: string; name: string; unit: string; department: string | null };
}

export interface ReagentMovementView {
  id: string;
  type: ReagentMovementType;
  source: ReagentMovementSource | null;
  change: number;
  balanceAfter: number;
  unitPrice: number | null;
  note: string | null;
  createdBy: UserRef;
  createdAt: Date;
}

export interface ReagentSummary {
  total: number;
  low: number;
  out: number;
}

const SORTS = { createdAt: 'r.createdAt', updatedAt: 'r.updatedAt', name: 'r.name', quantity: 'r.quantity' };
const MOVEMENT_SORTS = { createdAt: 'm.createdAt' };
const AUDIT_FIELDS = ['name', 'unit', 'departmentId', 'minQuantity', 'note', 'isActive'] as const;
/** Level SQL used by the list filter; must match `stockLevel()`. */
const LEVEL_SQL = {
  out: 'r.quantity <= 0',
  low: 'r.quantity > 0 AND r.minQuantity > 0 AND r.quantity <= r.minQuantity',
  ok: 'r.quantity > 0 AND (r.minQuantity = 0 OR r.quantity > r.minQuantity)',
};

/** "1234.5" → "1 234,5" (up to 3 decimals), for Telegram texts. */
const formatQty = (n: number): string => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 }).format(n).replace(/\s/g, ' ');

export const stockAlertText = (r: Pick<Reagent, 'name' | 'unit' | 'quantity' | 'minQuantity'>, department: string | null, level: StockLevel): string => {
  const where = department ? `\nBo‘lim: ${department}` : '';
  if (level === 2) return `⛔ «${r.name}» tugadi: omborda qolmadi.${where}\nYangi partiya buyurtma qiling.`;
  return `⚠️ «${r.name}» kam qoldi: ${formatQty(r.quantity)} ${r.unit} (eng kami ${formatQty(r.minQuantity)} ${r.unit}).${where}`;
};

/** Reagent / consumable stock with an in-out ledger and low-stock Telegram alerts. */
@Injectable()
export class ReagentsService {
  private readonly logger = new Logger(ReagentsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly telegram: TelegramNotifier,
    private readonly settings: SettingsService,
  ) {}

  async findAll(query: ReagentQueryDto): Promise<Paginated<ReagentView>> {
    const qb = this.baseQuery();
    if (query.departmentId) qb.andWhere('r.departmentId = :departmentId', { departmentId: query.departmentId });
    if (query.active !== undefined) qb.andWhere('r.isActive = :active', { active: query.active });
    if (query.status) qb.andWhere(LEVEL_SQL[query.status]);
    if (query.search) qb.andWhere("(r.name ILIKE :s ESCAPE '\\' OR r.note ILIKE :s ESCAPE '\\')", { s: `%${escapeLike(query.search)}%` });
    qb.orderBy(resolveSort(query.sortBy, SORTS, 'name'), query.sortBy ? query.sortOrder : 'ASC')
      .addOrderBy('r.id')
      .skip(query.skip)
      .take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    const expiry = await this.nextExpiries(rows.map((r) => r.id));
    return paginated(
      rows.map((r) => present(r, expiry.get(r.id) ?? null)),
      total,
      query.page,
      query.limit,
    );
  }

  private async nextExpiries(ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows = await this.dataSource.query<{ reagent_id: string; next: string }[]>(
      `SELECT reagent_id, to_char(min(expires_on), 'YYYY-MM-DD') AS next FROM reagent_lots WHERE reagent_id = ANY($1::uuid[]) AND remaining_qty > 0 GROUP BY reagent_id`,
      [ids],
    );
    return new Map(rows.map((r) => [r.reagent_id, r.next]));
  }

  /** Batches of a reagent, the ones still in stock first (earliest expiry first). */
  async lots(id: string): Promise<ReagentLotView[]> {
    if (!(await this.dataSource.getRepository(Reagent).exists({ where: { id } }))) throw new NotFoundException('Reagent not found');
    const today = dateInTz(await this.settings.getTimezone());
    const rows = await this.dataSource
      .getRepository(ReagentLot)
      .createQueryBuilder('l')
      .leftJoin('l.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .where('l.reagentId = :id', { id })
      .addSelect('(l.remaining_qty > 0)', 'in_stock')
      .orderBy('in_stock', 'DESC')
      .addOrderBy('l.expiresOn', 'ASC')
      .addOrderBy('l.createdAt', 'ASC')
      .take(200)
      .getMany();
    return rows.map((l) => presentLot(l, today));
  }

  /** Batches still in stock that expire within `days` days or already expired, across active reagents. */
  async expiring(query: ExpiringQueryDto): Promise<ExpiringLotView[]> {
    const today = dateInTz(await this.settings.getTimezone());
    const days = query.days ?? EXPIRY_SOON_DAYS;
    const qb = this.dataSource
      .getRepository(ReagentLot)
      .createQueryBuilder('l')
      .innerJoinAndSelect('l.reagent', 'r')
      .leftJoinAndSelect('r.department', 'd')
      .leftJoin('l.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .where('l.remainingQty > 0 AND r.isActive')
      .andWhere(`l.expiresOn <= (:today::date + :days::int)`, { today, days });
    if (query.departmentId) qb.andWhere('r.departmentId = :dept', { dept: query.departmentId });
    const rows = await qb.orderBy('l.expiresOn', 'ASC').addOrderBy('r.name', 'ASC').take(500).getMany();
    return rows.map((l) => ({
      ...presentLot(l, today),
      reagent: { id: l.reagent!.id, name: l.reagent!.name, unit: l.reagent!.unit, department: l.reagent!.department?.name ?? null },
    }));
  }

  /**
   * Daily expiry alerts: one Telegram message listing the batches that newly reached "expires within 30 days" or
   * "expired"; each batch is reported once per level.
   */
  async notifyExpiring(): Promise<number> {
    const today = dateInTz(await this.settings.getTimezone());
    const due = await this.dataSource.transaction(async (manager) => {
      const rows = await manager
        .getRepository(ReagentLot)
        .createQueryBuilder('l')
        .innerJoinAndSelect('l.reagent', 'r')
        .where('l.remainingQty > 0 AND r.isActive')
        .andWhere(`l.expiresOn <= (:today::date + :days::int)`, { today, days: EXPIRY_SOON_DAYS })
        .orderBy('l.expiresOn', 'ASC')
        .setLock('pessimistic_write', undefined, ['l'])
        .setOnLocked('skip_locked')
        .getMany();
      const out = rows.map((l) => ({ lot: l, level: expiryLevel(l.expiresOn, today) })).filter((x) => x.level > x.lot.alertLevel);
      for (const x of out) await manager.getRepository(ReagentLot).update(x.lot.id, { alertLevel: x.level });
      return out;
    });
    if (!due.length) return 0;
    const line = (x: (typeof due)[number]) =>
      `• ${x.lot.reagent!.name}${x.lot.lotNumber ? ` (partiya ${x.lot.lotNumber})` : ''}: ${formatQty(x.lot.remainingQty)} ${x.lot.reagent!.unit}, ${x.lot.expiresOn}`;
    const expired = due.filter((x) => x.level === 2);
    const soon = due.filter((x) => x.level === 1);
    const parts: string[] = [];
    if (expired.length) parts.push(`⛔ Yaroqlilik muddati o‘tdi:\n${expired.slice(0, 30).map(line).join('\n')}`);
    if (soon.length) parts.push(`⚠️ ${EXPIRY_SOON_DAYS} kun ichida muddati tugaydi:\n${soon.slice(0, 30).map(line).join('\n')}`);
    if (!(await this.telegram.send(`${parts.join('\n\n')}\nMuddati o‘tganini hisobdan chiqarish so‘rovi orqali chiqaring.`))) {
      this.logger.warn(`Expiry alert for ${due.length} lot(s) not sent (Telegram off or failed)`);
    }
    return due.length;
  }

  /** Counts of active reagents that need attention (navigation badge, dashboard). */
  async summary(): Promise<ReagentSummary> {
    const [row] = await this.dataSource.query<{ total: number; low: number; out: number }[]>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE quantity > 0 AND min_quantity > 0 AND quantity <= min_quantity)::int AS low,
              count(*) FILTER (WHERE quantity <= 0)::int AS out
         FROM reagents WHERE is_active`,
    );
    return row;
  }

  async findOne(id: string): Promise<ReagentView> {
    const reagent = await this.baseQuery().where('r.id = :id', { id }).getOne();
    if (!reagent) throw new NotFoundException('Reagent not found');
    return present(reagent, (await this.nextExpiries([id])).get(id) ?? null);
  }

  async movements(id: string, query: ReagentMovementQueryDto): Promise<Paginated<ReagentMovementView>> {
    if (!(await this.dataSource.getRepository(Reagent).exists({ where: { id } }))) throw new NotFoundException('Reagent not found');
    const qb = this.dataSource
      .getRepository(ReagentMovement)
      .createQueryBuilder('m')
      .leftJoin('m.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .where('m.reagentId = :id', { id });
    if (query.type) qb.andWhere('m.type = :type', { type: query.type });
    qb.orderBy(resolveSort(query.sortBy, MOVEMENT_SORTS), query.sortOrder).addOrderBy('m.id', 'DESC').skip(query.skip).take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    return paginated(
      rows.map((m) => ({ id: m.id, type: m.type, source: m.source, change: m.change, balanceAfter: m.balanceAfter, unitPrice: m.unitPrice, note: m.note, createdBy: pickUserRef(m.createdBy), createdAt: m.createdAt })),
      total,
      query.page,
      query.limit,
    );
  }

  async create(dto: CreateReagentDto, user: AuthUser, meta: RequestMeta): Promise<ReagentView> {
    const id = await this.dataSource.transaction(async (manager) => {
      await this.assertNameFree(manager, dto.name);
      const department = await this.department(manager, dto.departmentId ?? null);
      const repo = manager.getRepository(Reagent);
      const saved = await repo.save(
        repo.create({
          name: dto.name,
          unit: dto.unit,
          departmentId: department?.id ?? null,
          minQuantity: dto.minQuantity ?? 0,
          note: dto.note ?? null,
          isActive: dto.isActive ?? true,
          quantity: 0,
          alertLevel: 0,
          createdById: user.id,
        }),
      );
      if (dto.initialQuantity && dto.initialQuantity > 0) {
        await this.record(manager, saved, { type: ReagentMovementType.IN, quantity: dto.initialQuantity, note: 'Boshlang‘ich qoldiq' }, user);
      }
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.CREATE,
          module: AUDIT_MODULES.REAGENTS,
          entity: 'Reagent',
          entityId: saved.id,
          newValue: { name: saved.name, unit: saved.unit, department: department?.name ?? null, minQuantity: saved.minQuantity, quantity: saved.quantity },
          description: `Reagent created: ${saved.name}`,
          meta,
        },
        manager,
      );
      // a new reagent with no (or little) stock is not news yet: remember its level without alerting
      await manager.getRepository(Reagent).update(saved.id, { alertLevel: stockLevel(saved.quantity, saved.minQuantity) });
      return saved.id;
    });
    return this.findOne(id);
  }

  async update(id: string, dto: UpdateReagentDto, user: AuthUser, meta: RequestMeta): Promise<ReagentView> {
    const alert = await this.dataSource.transaction(async (manager) => {
      const reagent = await this.locked(manager, id);
      if (dto.name !== undefined && dto.name.toLowerCase() !== reagent.name.toLowerCase()) await this.assertNameFree(manager, dto.name, id);
      const patch: Partial<Reagent> = {};
      if (dto.name !== undefined) patch.name = dto.name;
      if (dto.unit !== undefined) patch.unit = dto.unit;
      if (dto.departmentId !== undefined) patch.departmentId = (await this.department(manager, dto.departmentId))?.id ?? null;
      if (dto.minQuantity !== undefined) patch.minQuantity = dto.minQuantity;
      if (dto.note !== undefined) patch.note = dto.note;
      if (dto.isActive !== undefined) patch.isActive = dto.isActive;
      const changed = AUDIT_FIELDS.filter((f) => f in patch && patch[f] !== reagent[f]);
      if (!changed.length) return null;
      const next = { ...reagent, ...patch };
      const level = stockLevel(next.quantity, next.minQuantity);
      await manager.getRepository(Reagent).update(id, { ...patch, alertLevel: level });
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.REAGENTS,
          entity: 'Reagent',
          entityId: id,
          oldValue: Object.fromEntries(changed.map((f) => [f, reagent[f]])),
          newValue: Object.fromEntries(changed.map((f) => [f, next[f]])),
          description: `Reagent updated: ${next.name}`,
          meta,
        },
        manager,
      );
      const send = next.isActive ? stockAlertToSend(level, reagent.alertLevel) : null;
      return send === null ? null : { reagent: next as Reagent, level: send };
    });
    if (alert) await this.alert(alert.reagent, alert.level);
    return this.findOne(id);
  }

  async move(id: string, dto: ReagentMovementDto, user: AuthUser, meta: RequestMeta): Promise<ReagentView> {
    if (dto.type !== ReagentMovementType.ADJUST && !(dto.quantity > 0)) throw new BadRequestException('Miqdor noldan katta bo‘lishi kerak');
    if ((dto.expiresOn || dto.lotNumber) && dto.type !== ReagentMovementType.IN) throw new BadRequestException('Partiya va muddat faqat kirimda yoziladi');
    if (dto.unitPrice != null && dto.type !== ReagentMovementType.IN) throw new BadRequestException('Narx faqat kirimda yoziladi');
    if (dto.expiresOn && dto.expiresOn < dateInTz(await this.settings.getTimezone())) {
      throw new BadRequestException({ code: 'LOT_EXPIRED', message: 'Yaroqlilik muddati o‘tgan partiyani kirim qilib bo‘lmaydi' });
    }
    if (dto.type === ReagentMovementType.ADJUST && !dto.note) throw new BadRequestException('Sanoqni tuzatish uchun izoh yozing');
    const twoPerson = (await this.settings.getAll()).reagentTwoPersonControl;
    if (twoPerson && dto.type === ReagentMovementType.ADJUST) {
      throw new ConflictException({ code: 'USE_INVENTORY', message: 'Qoldiq faqat ikki kishi tasdiqlagan inventarizatsiya orqali tuzatiladi' });
    }
    const alert = await this.dataSource.transaction(async (manager) => {
      const reagent = await this.locked(manager, id);
      if (twoPerson && dto.type === ReagentMovementType.OUT) {
        const [row] = await manager.query<{ has: boolean }[]>(`SELECT EXISTS (SELECT 1 FROM reagent_norms WHERE reagent_id = $1) AS has`, [id]);
        if (row.has) {
          throw new ConflictException({
            code: 'USE_WRITEOFF',
            message: 'Bu reagent tahlil me’yori bo‘yicha avtomatik chiqariladi. Boshqa sabab bo‘lsa, hisobdan chiqarish so‘rovini yuboring',
          });
        }
      }
      if (!reagent.isActive) throw new ConflictException({ code: 'REAGENT_INACTIVE', message: 'Reagent nofaol: avval uni faollashtiring' });
      const before = reagent.quantity;
      const movement = await this.record(manager, reagent, dto, user);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.REAGENTS,
          entity: 'ReagentMovement',
          entityId: movement.id,
          oldValue: { quantity: before },
          newValue: { type: movement.type, change: movement.change, quantity: movement.balanceAfter, note: movement.note, ...(movement.unitPrice != null ? { unitPrice: movement.unitPrice } : {}), ...(dto.expiresOn ? { lot: { lotNumber: dto.lotNumber ?? null, expiresOn: dto.expiresOn } } : {}) },
          description: `Reagent ${reagent.name}: ${movement.type} ${movement.change} ${reagent.unit}`,
          meta,
        },
        manager,
      );
      const level = stockLevel(reagent.quantity, reagent.minQuantity);
      const send = stockAlertToSend(level, reagent.alertLevel);
      await manager.getRepository(Reagent).update(id, { alertLevel: level });
      return send === null ? null : { reagent, level: send };
    });
    if (alert) await this.alert(alert.reagent, alert.level);
    return this.findOne(id);
  }

  /**
   * For other modules (norm deduction, inventory, write-offs): locks the reagent, writes the movement inside the caller's
   * transaction and updates the alert level. The caller sends `stockAlert` after commit when it is not null.
   */
  async recordInTransaction(
    manager: EntityManager,
    reagentId: string,
    input: { type: ReagentMovementType; quantity: number; note: string; source: ReagentMovementSource; lotId?: string | null },
    userId: string | null,
  ): Promise<{ movement: ReagentMovement; reagent: Reagent; before: number; stockAlert: { reagent: Reagent; level: StockLevel } | null }> {
    const reagent = await this.locked(manager, reagentId);
    const before = reagent.quantity;
    const movement = await this.record(manager, reagent, { type: input.type, quantity: input.quantity, note: input.note }, userId, input.source, input.lotId);
    const level = stockLevel(reagent.quantity, reagent.minQuantity);
    const send = reagent.isActive ? stockAlertToSend(level, reagent.alertLevel) : null;
    await manager.getRepository(Reagent).update(reagentId, { alertLevel: level });
    return { movement, reagent, before, stockAlert: send === null ? null : { reagent, level: send } };
  }

  /** Low-stock alert after a commit (see `recordInTransaction`). */
  async sendStockAlert(alert: { reagent: Reagent; level: StockLevel } | null): Promise<void> {
    if (alert) await this.alert(alert.reagent, alert.level);
  }

  /**
   * Writes the movement and the new stock on a locked (or just created) reagent; mutates `reagent.quantity`.
   * An IN with `expiresOn` records a batch; any decrease takes from the batches first-expired-first-out
   * (`firstLotId` first).
   */
  private async record(
    manager: EntityManager,
    reagent: Reagent,
    dto: ReagentMovementDto,
    user: AuthUser | string | null,
    source: ReagentMovementSource | null = null,
    firstLotId: string | null = null,
  ): Promise<ReagentMovement> {
    if ((dto.expiresOn || dto.lotNumber) && dto.type !== ReagentMovementType.IN) throw new BadRequestException('Partiya va muddat faqat kirimda yoziladi');
    if (dto.lotNumber && !dto.expiresOn) throw new BadRequestException('Partiya uchun yaroqlilik muddatini kiriting');
    const result = applyMovement(reagent.quantity, dto.type, dto.quantity);
    if ('error' in result) {
      if (result.error === 'NOT_ENOUGH') {
        throw new ConflictException({ code: 'REAGENT_NOT_ENOUGH', message: `Omborda yetarli emas: ${formatQty(reagent.quantity)} ${reagent.unit} bor` });
      }
      throw new BadRequestException('Qoldiq o‘zgarmaydi');
    }
    const repo = manager.getRepository(ReagentMovement);
    const movement = await repo.save(
      repo.create({
        reagentId: reagent.id,
        type: dto.type,
        change: result.change,
        balanceAfter: result.balance,
        note: dto.note ?? null,
        unitPrice: dto.type === ReagentMovementType.IN ? (dto.unitPrice ?? null) : null,
        source,
        createdById: typeof user === 'string' || user === null ? user : user.id,
      }),
    );
    await manager.getRepository(Reagent).update(reagent.id, { quantity: result.balance });
    reagent.quantity = result.balance;
    const userId = typeof user === 'string' || user === null ? user : user.id;
    const lots = manager.getRepository(ReagentLot);
    if (dto.type === ReagentMovementType.IN && dto.expiresOn) {
      await lots.insert({ reagentId: reagent.id, lotNumber: dto.lotNumber ?? null, expiresOn: dto.expiresOn, receivedQty: result.change, remainingQty: result.change, movementId: movement.id, createdById: userId });
    } else if (result.change < 0) {
      // the reagent row is locked, so its lots cannot change under us
      const open = await lots.createQueryBuilder('l').where('l.reagentId = :id AND l.remainingQty > 0', { id: reagent.id }).orderBy('l.expiresOn', 'ASC').addOrderBy('l.createdAt', 'ASC').getMany();
      const { takes } = fefoConsume(
        open.map((l) => ({ id: l.id, expiresOn: l.expiresOn, remaining: l.remainingQty })),
        -result.change,
        firstLotId,
      );
      for (const t of takes) await lots.createQueryBuilder().update().set({ remainingQty: () => `remaining_qty - ${Number(t.quantity)}` }).where('id = :id', { id: t.id }).execute();
    }
    return movement;
  }

  private async alert(reagent: Reagent, level: StockLevel): Promise<void> {
    const department = reagent.departmentId
      ? (await this.dataSource.getRepository(Department).findOne({ where: { id: reagent.departmentId }, select: { id: true, name: true } }))?.name ?? null
      : null;
    if (!(await this.telegram.send(stockAlertText(reagent, department, level)))) {
      this.logger.warn(`Reagent ${reagent.name}: low-stock alert not sent (Telegram off or failed)`);
    }
  }

  private async locked(manager: EntityManager, id: string): Promise<Reagent> {
    const reagent = await manager.getRepository(Reagent).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!reagent) throw new NotFoundException('Reagent not found');
    return reagent;
  }

  private async department(manager: EntityManager, id: string | null): Promise<Department | null> {
    if (!id) return null;
    const department = await manager.getRepository(Department).findOne({ where: { id }, select: { id: true, name: true } });
    if (!department) throw new BadRequestException('Bo‘lim topilmadi');
    return department;
  }

  private async assertNameFree(manager: EntityManager, name: string, exceptId?: string): Promise<void> {
    const qb = manager.getRepository(Reagent).createQueryBuilder('r').where('lower(r.name) = lower(:name)', { name });
    if (exceptId) qb.andWhere('r.id <> :exceptId', { exceptId });
    if (await qb.getExists()) throw new ConflictException({ code: 'REAGENT_NAME_TAKEN', message: 'Bunday nomli reagent allaqachon bor' });
  }

  private baseQuery() {
    return this.dataSource
      .getRepository(Reagent)
      .createQueryBuilder('r')
      .leftJoin('r.department', 'd')
      .addSelect(['d.id', 'd.name', 'd.code'])
      .leftJoin('r.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName']);
  }
}

const presentLot = (l: ReagentLot, today: string): ReagentLotView => ({
  id: l.id,
  lotNumber: l.lotNumber,
  expiresOn: l.expiresOn,
  receivedQty: l.receivedQty,
  remainingQty: l.remainingQty,
  level: l.remainingQty > 0 ? expiryLevel(l.expiresOn, today) : 0,
  daysLeft: daysLeft(l.expiresOn, today),
  createdBy: pickUserRef(l.createdBy),
  createdAt: l.createdAt,
});

const present = (r: Reagent, nextExpiry: string | null): ReagentView => ({
  id: r.id,
  name: r.name,
  unit: r.unit,
  department: r.department ? { id: r.department.id, name: r.department.name, code: r.department.code } : null,
  quantity: r.quantity,
  minQuantity: r.minQuantity,
  level: stockLevel(r.quantity, r.minQuantity),
  note: r.note,
  isActive: r.isActive,
  nextExpiry,
  createdBy: pickUserRef(r.createdBy),
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});
