import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike } from '../../common/dto/pagination-query.dto';
import { TelegramNotifier } from '../../common/notifications/telegram-notifier';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { pickUserRef } from '../../common/utils/person.util';
import { dayRangeToUtc, formatDateTime } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { LabTest } from '../lab-reports/entities/lab-test.entity';
import { SettingsService } from '../settings/settings.service';
import { evaluateWestgard, QcStatus, WestgardRule, zScore } from './domain/westgard';
import { CreateQcMaterialDto, CreateQcResultDto, QcCorrectiveActionDto, QcMaterialQueryDto, QcResultsQueryDto, UpdateQcMaterialDto } from './dto/equipment.dto';
import { Equipment } from './entities/equipment.entity';
import { QcMaterial, QcResult } from './entities/qc.entity';

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface QcMaterialView {
  id: string;
  equipment: { id: string; name: string; model: string | null } | null;
  test: { id: string; code: string; name: string } | null;
  analyte: string;
  level: string;
  lotNumber: string | null;
  expiresOn: string | null;
  unit: string | null;
  targetMean: number;
  targetSd: number;
  isActive: boolean;
  /** The newest result, for the list. */
  last: { measuredAt: Date; value: number; z: number; status: QcStatus } | null;
}

export interface QcResultView {
  id: string;
  measuredAt: Date;
  value: number;
  z: number;
  status: QcStatus;
  rules: WestgardRule[];
  note: string | null;
  correctiveAction: string | null;
  createdBy: UserRef;
}

/** History used by the multi-value rules (10x needs the nine before the new one). */
const RULE_HISTORY = 9;

/** Internal quality control: control materials per analyzer, daily values with Westgard rules, Telegram alert on reject. */
@Injectable()
export class QcService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly telegram: TelegramNotifier,
  ) {}

  async materials(query: QcMaterialQueryDto): Promise<Paginated<QcMaterialView>> {
    const qb = this.dataSource
      .getRepository(QcMaterial)
      .createQueryBuilder('m')
      .leftJoinAndSelect('m.equipment', 'e')
      .leftJoinAndSelect('m.test', 't');
    if (query.equipmentId) qb.andWhere('m.equipmentId = :equipmentId', { equipmentId: query.equipmentId });
    if (query.active !== undefined) qb.andWhere('m.isActive = :active', { active: query.active });
    if (query.search) qb.andWhere("(m.analyte ILIKE :s ESCAPE '\\' OR m.lotNumber ILIKE :s ESCAPE '\\' OR e.name ILIKE :s ESCAPE '\\')", { s: `%${escapeLike(query.search)}%` });
    qb.orderBy('e.name', 'ASC', 'NULLS LAST').addOrderBy('m.analyte', 'ASC').addOrderBy('m.level', 'ASC').skip(query.skip).take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    const last = await this.lastResults(rows.map((r) => r.id));
    return paginated(rows.map((m) => this.present(m, last.get(m.id) ?? null)), total, query.page, query.limit);
  }

  async material(id: string): Promise<QcMaterialView> {
    const m = await this.dataSource.getRepository(QcMaterial).findOne({ where: { id }, relations: { equipment: true, test: true } });
    if (!m) throw new NotFoundException('Control material not found');
    return this.present(m, (await this.lastResults([id])).get(id) ?? null);
  }

  async createMaterial(dto: CreateQcMaterialDto, user: AuthUser, meta: RequestMeta): Promise<QcMaterialView> {
    const id = await this.dataSource.transaction(async (manager) => {
      await this.assertRefs(manager, dto.equipmentId ?? null, dto.testId ?? null);
      const repo = manager.getRepository(QcMaterial);
      const saved = await repo.save(
        repo.create({
          equipmentId: dto.equipmentId ?? null,
          testId: dto.testId ?? null,
          analyte: dto.analyte,
          level: dto.level,
          lotNumber: dto.lotNumber ?? null,
          expiresOn: dto.expiresOn?.slice(0, 10) ?? null,
          unit: dto.unit ?? null,
          targetMean: dto.targetMean,
          targetSd: dto.targetSd,
          isActive: dto.isActive ?? true,
        }),
      );
      await this.audit.log(
        { userId: user.id, action: AuditAction.CREATE, module: AUDIT_MODULES.EQUIPMENT, entity: 'QcMaterial', entityId: saved.id, newValue: { ...dto }, description: `QC material: ${saved.analyte} ${saved.level}`, meta },
        manager,
      );
      return saved.id;
    });
    return this.material(id);
  }

  /** A new lot needs a new material (new mean / SD); editing the target keeps old results with their old z-scores. */
  async updateMaterial(id: string, dto: UpdateQcMaterialDto, user: AuthUser, meta: RequestMeta): Promise<QcMaterialView> {
    await this.dataSource.transaction(async (manager) => {
      const m = await manager.getRepository(QcMaterial).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!m) throw new NotFoundException('Control material not found');
      await this.assertRefs(manager, dto.equipmentId !== undefined ? dto.equipmentId : m.equipmentId, dto.testId !== undefined ? dto.testId : m.testId);
      const patch: Partial<QcMaterial> = {};
      for (const k of ['equipmentId', 'testId', 'analyte', 'level', 'lotNumber', 'unit', 'targetMean', 'targetSd', 'isActive'] as const) {
        if (dto[k] !== undefined) (patch as Record<string, unknown>)[k] = dto[k];
      }
      if (dto.expiresOn !== undefined) patch.expiresOn = dto.expiresOn?.slice(0, 10) ?? null;
      if (!Object.keys(patch).length) return;
      await manager.getRepository(QcMaterial).update(id, patch);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.EQUIPMENT,
          entity: 'QcMaterial',
          entityId: id,
          oldValue: Object.fromEntries(Object.keys(patch).map((k) => [k, (m as unknown as Record<string, unknown>)[k]])),
          newValue: patch,
          description: `QC material updated: ${m.analyte} ${m.level}`,
          meta,
        },
        manager,
      );
    });
    return this.material(id);
  }

  /** Levey-Jennings data: results of a material in a period (default: last 31 days), oldest first. */
  async results(id: string, query: QcResultsQueryDto): Promise<QcResultView[]> {
    await this.material(id);
    const tz = await this.settings.getTimezone();
    const range = dayRangeToUtc(tz, query.dateFrom, query.dateTo);
    const qb = this.dataSource
      .getRepository(QcResult)
      .createQueryBuilder('r')
      .leftJoin('r.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .where('r.materialId = :id', { id });
    qb.andWhere('r.measuredAt >= :from', { from: range.from ?? new Date(Date.now() - 31 * 86_400_000) });
    if (range.to) qb.andWhere('r.measuredAt < :to', { to: range.to });
    const rows = await qb.orderBy('r.measuredAt', 'ASC').take(1000).getMany();
    return rows.map((r) => this.presentResult(r));
  }

  async addResult(id: string, dto: CreateQcResultDto, user: AuthUser, meta: RequestMeta): Promise<QcResultView> {
    const measuredAt = dto.measuredAt ? new Date(dto.measuredAt) : new Date();
    if (measuredAt.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('The time is in the future');
    const { saved, material } = await this.dataSource.transaction(async (manager) => {
      const m = await manager.getRepository(QcMaterial).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!m) throw new NotFoundException('Control material not found');
      if (!m.isActive) throw new ConflictException({ message: 'The material is not active', code: 'QC_INACTIVE' });
      const history = await manager
        .getRepository(QcResult)
        .createQueryBuilder('r')
        .where('r.materialId = :id AND r.measuredAt <= :at', { id, at: measuredAt })
        .orderBy('r.measuredAt', 'DESC')
        .take(RULE_HISTORY)
        .getMany();
      const z = Math.round(zScore(dto.value, m.targetMean, m.targetSd) * 1000) / 1000;
      const verdict = evaluateWestgard(z, history.map((h) => zScore(h.value, m.targetMean, m.targetSd)));
      const repo = manager.getRepository(QcResult);
      const row = await repo.save(repo.create({ materialId: id, measuredAt, value: dto.value, z, status: verdict.status, rules: verdict.rules, note: dto.note ?? null, createdById: user.id }));
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.CREATE,
          module: AUDIT_MODULES.EQUIPMENT,
          entity: 'QcResult',
          entityId: row.id,
          newValue: { material: `${m.analyte} ${m.level}`, value: dto.value, z, status: verdict.status, rules: verdict.rules },
          description: `QC ${m.analyte} ${m.level}: ${dto.value} (${verdict.status})`,
          meta,
        },
        manager,
      );
      return { saved: row, material: m };
    });
    if (saved.status === 'REJECT') {
      const s = await this.settings.getAll();
      const equipment = material.equipmentId ? await this.dataSource.getRepository(Equipment).findOne({ where: { id: material.equipmentId } }) : null;
      await this.telegram.send(
        `⛔ Sifat nazorati: «${material.analyte}» (${material.level}${equipment ? `, ${equipment.name}` : ''}) — seriya rad etildi.\n` +
          `Qiymat: ${saved.value}${material.unit ? ` ${material.unit}` : ''} (maqsad ${material.targetMean} ± ${material.targetSd}, z = ${saved.z})\n` +
          `Qoida: ${saved.rules.join(', ')}\nVaqt: ${formatDateTime(saved.measuredAt, s.timezone)}\nBemor natijalarini chiqarishdan oldin sababini aniqlang.`,
      );
    }
    return this.presentResult({ ...saved, createdBy: null });
  }

  async correctiveAction(resultId: string, dto: QcCorrectiveActionDto, user: AuthUser, meta: RequestMeta): Promise<QcResultView> {
    await this.dataSource.transaction(async (manager) => {
      const r = await manager.getRepository(QcResult).findOne({ where: { id: resultId } });
      if (!r) throw new NotFoundException('QC result not found');
      await manager.getRepository(QcResult).update(resultId, { correctiveAction: dto.correctiveAction });
      await this.audit.log(
        { userId: user.id, action: AuditAction.UPDATE, module: AUDIT_MODULES.EQUIPMENT, entity: 'QcResult', entityId: resultId, newValue: { ...dto }, description: 'QC corrective action recorded', meta },
        manager,
      );
    });
    const row = await this.dataSource.getRepository(QcResult).findOneOrFail({ where: { id: resultId }, relations: { createdBy: true } });
    return this.presentResult(row);
  }

  private async lastResults(materialIds: string[]): Promise<Map<string, QcMaterialView['last']>> {
    const map = new Map<string, QcMaterialView['last']>();
    if (!materialIds.length) return map;
    const rows = await this.dataSource.query<{ material_id: string; measured_at: Date; value: string; z: string; status: QcStatus }[]>(
      `SELECT DISTINCT ON (material_id) material_id, measured_at, value, z, status FROM qc_results WHERE material_id = ANY($1::uuid[]) ORDER BY material_id, measured_at DESC`,
      [materialIds],
    );
    for (const r of rows) map.set(r.material_id, { measuredAt: r.measured_at, value: Number(r.value), z: Number(r.z), status: r.status });
    return map;
  }

  private present(m: QcMaterial, last: QcMaterialView['last']): QcMaterialView {
    return {
      id: m.id,
      equipment: m.equipment ? { id: m.equipment.id, name: m.equipment.name, model: m.equipment.model } : null,
      test: m.test ? { id: m.test.id, code: m.test.code, name: m.test.name } : null,
      analyte: m.analyte,
      level: m.level,
      lotNumber: m.lotNumber,
      expiresOn: m.expiresOn,
      unit: m.unit,
      targetMean: m.targetMean,
      targetSd: m.targetSd,
      isActive: m.isActive,
      last,
    };
  }

  private presentResult(r: QcResult): QcResultView {
    return { id: r.id, measuredAt: r.measuredAt, value: r.value, z: r.z, status: r.status, rules: r.rules, note: r.note, correctiveAction: r.correctiveAction, createdBy: pickUserRef(r.createdBy) };
  }

  private async assertRefs(manager: EntityManager, equipmentId: string | null, testId: string | null): Promise<void> {
    if (equipmentId && !(await manager.getRepository(Equipment).exists({ where: { id: equipmentId } }))) throw new BadRequestException('Equipment not found');
    if (testId && !(await manager.getRepository(LabTest).exists({ where: { id: testId } }))) throw new BadRequestException('Lab test not found');
  }
}
