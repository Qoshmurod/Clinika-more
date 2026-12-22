import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Brackets, DataSource, EntityManager } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike } from '../../common/dto/pagination-query.dto';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { pickUserRef } from '../../common/utils/person.util';
import { dateInTz, dayRangeToUtc } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { SampleStatus } from '../lab-samples/domain/sample-rules';
import { LabSample } from '../lab-samples/entities/lab-sample.entity';
import { LabSamplesService } from '../lab-samples/lab-samples.service';
import { Contract } from '../payments/entities/contract.entity';
import { SettingsService } from '../settings/settings.service';
import { checkActTimes, formatActNumber, KIND_LABEL, ObjectKind } from './domain/act-rules';
import { CreateSamplingActDto, SamplingActQueryDto } from './dto/sampling-act.dto';
import { LabSampleObject } from './entities/lab-sample-object.entity';
import { SamplingAct } from './entities/sampling-act.entity';

export interface SamplingActListItem {
  id: string;
  actNumber: string;
  organization: string;
  objectName: string;
  sampledAt: Date;
  deliveredAt: Date;
  samples: Record<SampleStatus, number> & { total: number };
}

export interface ActSampleView {
  id: string;
  barcode: string;
  status: SampleStatus;
  rejectReason: string | null;
  note: string | null;
  position: number;
  kind: ObjectKind;
  name: string;
  samplingPoint: string | null;
  manufacturer: string | null;
  producedOn: string | null;
  productionShift: string | null;
  batchSize: string | null;
  batchNumber: string | null;
  amount: string | null;
  documentNumber: string | null;
  packaging: string | null;
  normativeDocument: string | null;
  purpose: string | null;
}

export interface SamplingActView {
  id: string;
  actNumber: string;
  contract: { id: string; contractNumber: string } | null;
  organization: string;
  objectName: string;
  address: string | null;
  sampledAt: Date;
  deliveredAt: Date;
  conditions: string | null;
  reason: string | null;
  note: string | null;
  samplerName: string;
  samplerPosition: string | null;
  representativeName: string | null;
  representativePosition: string | null;
  samples: ActSampleView[];
  createdBy: { id: string; firstName: string; lastName: string } | null;
  createdAt: Date;
}

export interface ActOrganization {
  contractId: string;
  contractNumber: string;
  organization: string;
}

const TIMES_MESSAGE = {
  'delivered-before-sampled': 'Yetkazilgan vaqt namuna olingan vaqtdan oldin bo‘lishi mumkin emas',
  'in-future': 'Yetkazilgan vaqt kelajakda bo‘lishi mumkin emas',
} as const;

/** Sampling acts: samples of water, food, air, swabs and sterility taken at an organization's site. */
@Injectable()
export class SamplingActsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly labSamples: LabSamplesService,
  ) {}

  async findAll(query: SamplingActQueryDto): Promise<Paginated<SamplingActListItem>> {
    const tz = await this.settings.getTimezone();
    const qb = this.dataSource.getRepository(SamplingAct).createQueryBuilder('a');
    if (query.contractId) qb.andWhere('a.contractId = :contractId', { contractId: query.contractId });
    const range = dayRangeToUtc(tz, query.dateFrom, query.dateTo);
    if (range.from) qb.andWhere('a.deliveredAt >= :from', { from: range.from });
    if (range.to) qb.andWhere('a.deliveredAt < :to', { to: range.to });
    if (query.search) {
      const s = `%${escapeLike(query.search)}%`;
      qb.andWhere(
        new Brackets((w) =>
          w
            .where("a.actNumber ILIKE :s ESCAPE '\\'", { s })
            .orWhere("a.organization ILIKE :s ESCAPE '\\'", { s })
            .orWhere("a.objectName ILIKE :s ESCAPE '\\'", { s }),
        ),
      );
    }
    const [acts, total] = await qb.orderBy('a.deliveredAt', query.sortOrder).addOrderBy('a.actNumber', query.sortOrder).skip(query.skip).take(query.limit).getManyAndCount();
    const counts = await this.countSamples(acts.map((a) => a.id));
    return paginated(
      acts.map((a) => ({
        id: a.id,
        actNumber: a.actNumber,
        organization: a.organization,
        objectName: a.objectName,
        sampledAt: a.sampledAt,
        deliveredAt: a.deliveredAt,
        samples: counts.get(a.id) ?? { total: 0, RECEIVED: 0, IN_ANALYSIS: 0, READY: 0, REJECTED: 0 },
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async findOne(id: string): Promise<SamplingActView> {
    const act = await this.dataSource
      .getRepository(SamplingAct)
      .createQueryBuilder('a')
      .leftJoin('a.contract', 'c')
      .addSelect(['c.id', 'c.contractNumber'])
      .leftJoin('a.createdBy', 'u')
      .addSelect(['u.id', 'u.firstName', 'u.lastName'])
      .leftJoinAndSelect('a.samples', 's')
      .leftJoinAndSelect('s.object', 'o')
      .where('a.id = :id', { id })
      .orderBy('o.position', 'ASC')
      .getOne();
    if (!act) throw new NotFoundException('Sampling act not found');
    return {
      id: act.id,
      actNumber: act.actNumber,
      contract: act.contract ? { id: act.contract.id, contractNumber: act.contract.contractNumber } : null,
      organization: act.organization,
      objectName: act.objectName,
      address: act.address,
      sampledAt: act.sampledAt,
      deliveredAt: act.deliveredAt,
      conditions: act.conditions,
      reason: act.reason,
      note: act.note,
      samplerName: act.samplerName,
      samplerPosition: act.samplerPosition,
      representativeName: act.representativeName,
      representativePosition: act.representativePosition,
      samples: (act.samples ?? []).map((s) => {
        const { sampleId: _sampleId, sample: _sample, ...object } = s.object!;
        return { id: s.id, barcode: s.barcode, status: s.status, rejectReason: s.rejectReason, note: s.note, ...object };
      }),
      createdBy: pickUserRef(act.createdBy),
      createdAt: act.createdAt,
    };
  }

  /** Organizations with a contract valid today, for the act form (no amounts: this needs no contract permission). */
  async organizations(): Promise<ActOrganization[]> {
    const today = dateInTz(await this.settings.getTimezone());
    return this.dataSource.query<ActOrganization[]>(
      `SELECT id AS "contractId", contract_number AS "contractNumber", organization
         FROM contracts
        WHERE is_active AND organization IS NOT NULL
          AND (start_date IS NULL OR start_date <= $1) AND (end_date IS NULL OR end_date >= $1)
        ORDER BY organization, contract_number`,
      [today],
    );
  }

  async create(dto: CreateSamplingActDto, user: AuthUser, meta: RequestMeta): Promise<SamplingActView> {
    const now = new Date();
    const sampledAt = new Date(dto.sampledAt);
    const deliveredAt = new Date(dto.deliveredAt);
    const wrong = checkActTimes(sampledAt, deliveredAt, now);
    if (wrong) throw new BadRequestException(TIMES_MESSAGE[wrong]);
    const tz = await this.settings.getTimezone();
    const today = dateInTz(tz, now);

    const id = await this.dataSource.transaction(async (manager) => {
      const contract = dto.contractId ? await manager.getRepository(Contract).findOne({ where: { id: dto.contractId } }) : null;
      if (dto.contractId && !contract) throw new BadRequestException('Shartnoma topilmadi');
      const organization = dto.organization ?? contract?.organization;
      if (!organization) throw new BadRequestException('Tashkilot nomini kiriting');

      const { samples, ...header } = dto;
      const actNumber = await this.nextActNumber(manager, Number(today.slice(0, 4)));
      const acts = manager.getRepository(SamplingAct);
      const act = await acts.save(acts.create({ ...header, contractId: contract?.id ?? null, organization, sampledAt, deliveredAt, actNumber, createdById: user.id }));

      const barcodes: string[] = [];
      for (const [index, { note, ...object }] of samples.entries()) {
        const barcode = await this.labSamples.nextBarcode(manager, today);
        const sample = await manager.getRepository(LabSample).save({
          barcode,
          patientId: null,
          samplingActId: act.id,
          sampleType: KIND_LABEL[object.kind],
          note: note ?? null,
          status: 'RECEIVED' as const,
          receivedAt: deliveredAt,
          receivedById: user.id,
        });
        await manager.getRepository(LabSampleObject).insert({ ...object, sampleId: sample.id, position: index + 1 });
        barcodes.push(barcode);
      }
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.CREATE,
          module: AUDIT_MODULES.LAB_SAMPLES,
          entity: 'SamplingAct',
          entityId: act.id,
          newValue: { actNumber, organization, objectName: act.objectName, sampledAt, deliveredAt, barcodes },
          description: `Sampling act ${actNumber}: ${organization}, ${barcodes.length} samples`,
          meta,
        },
        manager,
      );
      return act.id;
    });
    return this.findOne(id);
  }

  private async countSamples(actIds: string[]): Promise<Map<string, SamplingActListItem['samples']>> {
    if (!actIds.length) return new Map();
    const rows = await this.dataSource.query<({ act_id: string } & SamplingActListItem['samples'])[]>(
      `SELECT sampling_act_id AS act_id, count(*)::int AS total,
              count(*) FILTER (WHERE status = 'RECEIVED')::int AS "RECEIVED",
              count(*) FILTER (WHERE status = 'IN_ANALYSIS')::int AS "IN_ANALYSIS",
              count(*) FILTER (WHERE status = 'READY')::int AS "READY",
              count(*) FILTER (WHERE status = 'REJECTED')::int AS "REJECTED"
         FROM lab_samples WHERE sampling_act_id = ANY($1::uuid[]) GROUP BY 1`,
      [actIds],
    );
    return new Map(rows.map(({ act_id, ...counts }) => [act_id, counts]));
  }

  /** The counter row stays locked until the caller's transaction commits, so numbers have no gaps or repeats. */
  private async nextActNumber(manager: EntityManager, year: number): Promise<string> {
    const rows: { last_number: number }[] = await manager.query(
      `INSERT INTO sampling_act_counters (year, last_number) VALUES ($1, 1)
       ON CONFLICT (year) DO UPDATE SET last_number = sampling_act_counters.last_number + 1
       RETURNING last_number`,
      [year],
    );
    return formatActNumber(year, Number(rows[0].last_number));
  }
}
