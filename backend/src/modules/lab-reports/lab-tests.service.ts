import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike } from '../../common/dto/pagination-query.dto';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { MedicalService } from '../services/entities/service.entity';
import { CreateLabTestDto, LabTestQueryDto, LabTestRangeDto, SetServiceTestsDto, UpdateLabTestDto } from './dto/lab-test.dto';
import { LabTestRange } from './entities/lab-test-range.entity';
import { LabTest } from './entities/lab-test.entity';
import { ServiceLabTest } from './entities/service-lab-test.entity';

export type LabTestView = Omit<LabTest, 'ranges'> & { ranges: Omit<LabTestRange, 'test' | 'testId'>[]; services: { id: string; name: string }[] };

const sortRanges = (ranges: LabTestRange[]) =>
  [...ranges].sort((a, b) => (a.gender ?? '').localeCompare(b.gender ?? '') || (a.ageFromMonths ?? -1) - (b.ageFromMonths ?? -1));

const rangeOut = ({ test: _t, testId: _id, ...rest }: LabTestRange) => rest;

/** The catalog of analytes, their reference ranges and which services include them. */
@Injectable()
export class LabTestsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async findAll(query: LabTestQueryDto): Promise<Paginated<LabTestView>> {
    const qb = this.dataSource.getRepository(LabTest).createQueryBuilder('t').leftJoinAndSelect('t.ranges', 'r');
    if (query.active !== undefined) qb.andWhere('t.isActive = :active', { active: query.active });
    if (query.serviceId) qb.innerJoin(ServiceLabTest, 'st', 'st.testId = t.id AND st.serviceId = :serviceId', { serviceId: query.serviceId });
    if (query.search) qb.andWhere("(t.name ILIKE :s ESCAPE '\\' OR t.code ILIKE :s ESCAPE '\\')", { s: `%${escapeLike(query.search)}%` });
    qb.orderBy('t.sortOrder', 'ASC').addOrderBy('t.name', 'ASC').addOrderBy('t.id').skip(query.skip).take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    const services = await this.servicesOf(rows.map((r) => r.id));
    return paginated(
      rows.map((t) => ({ ...t, ranges: sortRanges(t.ranges ?? []).map(rangeOut), services: services.get(t.id) ?? [] })),
      total,
      query.page,
      query.limit,
    );
  }

  async findOne(id: string): Promise<LabTestView> {
    const test = await this.dataSource.getRepository(LabTest).findOne({ where: { id }, relations: { ranges: true } });
    if (!test) throw new NotFoundException('Lab test not found');
    const services = await this.servicesOf([id]);
    return { ...test, ranges: sortRanges(test.ranges ?? []).map(rangeOut), services: services.get(id) ?? [] };
  }

  async create(dto: CreateLabTestDto, user: AuthUser, meta: RequestMeta): Promise<LabTestView> {
    const id = await this.dataSource.transaction(async (manager) => {
      await this.assertCodeFree(manager, dto.code);
      this.assertShape(dto.resultType ?? 'NUMBER', dto.options ?? [], dto.positiveAnswers ?? [], dto.ranges ?? []);
      const repo = manager.getRepository(LabTest);
      const saved = await repo.save(
        repo.create({
          code: dto.code,
          name: dto.name,
          unit: dto.unit ?? null,
          resultType: dto.resultType ?? 'NUMBER',
          options: dto.options ?? [],
          positiveAnswers: dto.positiveAnswers ?? [],
          decimals: dto.decimals ?? 1,
          deltaPercent: dto.deltaPercent ?? null,
          deltaAbsolute: dto.deltaAbsolute ?? null,
          deltaDays: dto.deltaDays ?? null,
          deltaAnswer: dto.deltaAnswer ?? false,
          method: dto.method ?? null,
          sortOrder: dto.sortOrder ?? 0,
          isActive: dto.isActive ?? true,
        }),
      );
      await this.replaceRanges(manager, saved.id, dto.ranges ?? []);
      await this.audit.log(
        { userId: user.id, action: AuditAction.CREATE, module: AUDIT_MODULES.LAB_REPORTS, entity: 'LabTest', entityId: saved.id, newValue: { ...dto }, description: `Lab test created: ${saved.code} ${saved.name}`, meta },
        manager,
      );
      return saved.id;
    });
    return this.findOne(id);
  }

  async update(id: string, dto: UpdateLabTestDto, user: AuthUser, meta: RequestMeta): Promise<LabTestView> {
    await this.dataSource.transaction(async (manager) => {
      const test = await manager.getRepository(LabTest).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!test) throw new NotFoundException('Lab test not found');
      test.ranges = await manager.getRepository(LabTestRange).find({ where: { testId: id } });
      if (dto.code !== undefined && dto.code.toLowerCase() !== test.code.toLowerCase()) await this.assertCodeFree(manager, dto.code, id);
      const { ranges, ...fields } = dto;
      const next = { ...test, ...fields };
      this.assertShape(next.resultType, next.options, next.positiveAnswers, ranges ?? test.ranges ?? []);
      await manager.getRepository(LabTest).update(id, {
        code: next.code,
        name: next.name,
        unit: next.unit,
        resultType: next.resultType,
        options: next.options,
        positiveAnswers: next.positiveAnswers,
        decimals: next.decimals,
        deltaPercent: next.deltaPercent,
        deltaAbsolute: next.deltaAbsolute,
        deltaDays: next.deltaDays,
        deltaAnswer: next.deltaAnswer,
        method: next.method,
        sortOrder: next.sortOrder,
        isActive: next.isActive,
      });
      if (ranges) await this.replaceRanges(manager, id, ranges);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.LAB_REPORTS,
          entity: 'LabTest',
          entityId: id,
          oldValue: { code: test.code, name: test.name, unit: test.unit, positiveAnswers: test.positiveAnswers, deltaPercent: test.deltaPercent, deltaAbsolute: test.deltaAbsolute, deltaDays: test.deltaDays, deltaAnswer: test.deltaAnswer, ranges: sortRanges(test.ranges ?? []).map(rangeOut) },
          newValue: { ...dto },
          description: `Lab test updated: ${next.code} ${next.name}`,
          meta,
        },
        manager,
      );
    });
    return this.findOne(id);
  }

  /** The tests of a service, in print order. */
  async forService(serviceId: string): Promise<LabTestView[]> {
    const links = await this.dataSource.getRepository(ServiceLabTest).find({ where: { serviceId }, order: { sortOrder: 'ASC' } });
    if (!links.length) return [];
    const tests = await this.dataSource.getRepository(LabTest).find({ where: { id: In(links.map((l) => l.testId)) }, relations: { ranges: true } });
    const byId = new Map(tests.map((t) => [t.id, t]));
    return links
      .map((l) => byId.get(l.testId))
      .filter((t): t is LabTest => !!t)
      .map((t) => ({ ...t, ranges: sortRanges(t.ranges ?? []).map(rangeOut), services: [] }));
  }

  async setServiceTests(serviceId: string, dto: SetServiceTestsDto, user: AuthUser, meta: RequestMeta): Promise<LabTestView[]> {
    const ids = [...new Set(dto.testIds)];
    await this.dataSource.transaction(async (manager) => {
      const service = await manager.getRepository(MedicalService).findOne({ where: { id: serviceId } });
      if (!service) throw new NotFoundException('Service not found');
      if (ids.length) {
        const found = await manager.getRepository(LabTest).count({ where: { id: In(ids) } });
        if (found !== ids.length) throw new BadRequestException('Unknown lab test');
      }
      const before = await manager.getRepository(ServiceLabTest).find({ where: { serviceId }, order: { sortOrder: 'ASC' } });
      await manager.getRepository(ServiceLabTest).delete({ serviceId });
      if (ids.length) await manager.getRepository(ServiceLabTest).insert(ids.map((testId, i) => ({ serviceId, testId, sortOrder: i })));
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.LAB_REPORTS,
          entity: 'ServiceLabTest',
          entityId: serviceId,
          oldValue: { testIds: before.map((b) => b.testId) },
          newValue: { testIds: ids },
          description: `Lab tests of service ${service.name}: ${ids.length}`,
          meta,
        },
        manager,
      );
    });
    return this.forService(serviceId);
  }

  private async servicesOf(testIds: string[]): Promise<Map<string, { id: string; name: string }[]>> {
    const map = new Map<string, { id: string; name: string }[]>();
    if (!testIds.length) return map;
    const rows = await this.dataSource
      .getRepository(ServiceLabTest)
      .createQueryBuilder('st')
      .innerJoin('st.service', 's')
      .select(['st.testId AS "testId"', 's.id AS "id"', 's.name AS "name"'])
      .where({ testId: In(testIds) })
      .orderBy('s.name')
      .getRawMany<{ testId: string; id: string; name: string }>();
    for (const r of rows) map.set(r.testId, [...(map.get(r.testId) ?? []), { id: r.id, name: r.name }]);
    return map;
  }

  private async assertCodeFree(manager: EntityManager, code: string, exceptId?: string): Promise<void> {
    const qb = manager.getRepository(LabTest).createQueryBuilder('t').where('lower(t.code) = lower(:code)', { code });
    if (exceptId) qb.andWhere('t.id <> :exceptId', { exceptId });
    if (await qb.getExists()) throw new ConflictException({ message: 'This code is already used', code: 'LAB_TEST_CODE_TAKEN' });
  }

  private assertShape(type: string, options: string[], positiveAnswers: string[], ranges: Pick<LabTestRangeDto, 'low' | 'high' | 'ageFromMonths' | 'ageToMonths'>[]): void {
    if (type === 'OPTION' && options.length < 2) throw new BadRequestException('A choice test needs at least two answers');
    if (positiveAnswers.length && (type === 'NUMBER' || (type === 'OPTION' && !positiveAnswers.every((a) => options.includes(a))))) {
      throw new BadRequestException('A positive answer must be one of the answers');
    }
    for (const r of ranges) {
      if (r.low != null && r.high != null && r.high < r.low) throw new BadRequestException('Range: the upper limit is below the lower one');
      if (r.ageFromMonths != null && r.ageToMonths != null && r.ageToMonths <= r.ageFromMonths) throw new BadRequestException('Range: wrong age band');
    }
  }

  private async replaceRanges(manager: EntityManager, testId: string, ranges: LabTestRangeDto[]): Promise<void> {
    await manager.getRepository(LabTestRange).delete({ testId });
    if (!ranges.length) return;
    await manager.getRepository(LabTestRange).insert(
      ranges.map((r) => ({
        testId,
        gender: r.gender ?? null,
        ageFromMonths: r.ageFromMonths ?? null,
        ageToMonths: r.ageToMonths ?? null,
        low: r.low ?? null,
        high: r.high ?? null,
        criticalLow: r.criticalLow ?? null,
        criticalHigh: r.criticalHigh ?? null,
        normalText: r.normalText ?? null,
        label: r.label ?? null,
      })),
    );
  }
}
