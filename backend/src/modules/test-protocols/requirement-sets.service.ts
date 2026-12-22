import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { LabResultType, LabTest } from '../lab-reports/entities/lab-test.entity';
import type { ObjectKind } from '../sampling-acts/domain/act-rules';
import { MedicalService } from '../services/entities/service.entity';
import { RequirementSetQueryDto, SaveRequirementSetDto } from './dto/test-protocol.dto';
import { RequirementSet, RequirementSetItem, RequirementSetService } from './entities/requirement-set.entity';

export interface RequirementItemView {
  testId: string;
  testCode: string;
  testName: string;
  unit: string | null;
  resultType: LabResultType;
  low: number | null;
  high: number | null;
  text: string | null;
}

export interface RequirementSetView {
  id: string;
  kind: ObjectKind;
  name: string;
  objectDocument: string | null;
  methodDocument: string | null;
  isActive: boolean;
  items: RequirementItemView[];
  /** Lab services done per sample: their reagent norms are written off. */
  services: { serviceId: string; name: string; quantity: number }[];
}

const present = (s: RequirementSet): RequirementSetView => ({
  id: s.id,
  kind: s.kind,
  name: s.name,
  objectDocument: s.objectDocument,
  methodDocument: s.methodDocument,
  isActive: s.isActive,
  items: [...(s.items ?? [])]
    .sort((a, b) => a.position - b.position)
    .map((i) => ({ testId: i.testId, testCode: i.test!.code, testName: i.test!.name, unit: i.test!.unit, resultType: i.test!.resultType, low: i.low, high: i.high, text: i.text })),
  services: (s.services ?? []).map((x) => ({ serviceId: x.serviceId, name: x.service!.name, quantity: x.quantity })).sort((a, b) => a.name.localeCompare(b.name)),
});

/** The laboratory's own lists of indicators and limits per kind of sample. The application ships none. */
@Injectable()
export class RequirementSetsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async findAll(query: RequirementSetQueryDto): Promise<RequirementSetView[]> {
    const rows = await this.dataSource.getRepository(RequirementSet).find({
      where: { ...(query.kind ? { kind: query.kind } : {}), ...(query.active === undefined ? {} : { isActive: query.active }) },
      relations: { items: { test: true }, services: { service: true } },
      order: { kind: 'ASC', name: 'ASC' },
    });
    return rows.map(present);
  }

  async findOne(id: string): Promise<RequirementSetView> {
    const set = await this.dataSource.getRepository(RequirementSet).findOne({ where: { id }, relations: { items: { test: true }, services: { service: true } } });
    if (!set) throw new NotFoundException('Requirement set not found');
    return present(set);
  }

  async save(id: string | null, dto: SaveRequirementSetDto, user: AuthUser, meta: RequestMeta): Promise<RequirementSetView> {
    const savedId = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(RequirementSet);
      const existing = id ? await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } }) : null;
      if (id && !existing) throw new NotFoundException('Requirement set not found');
      const { items, services, ...header } = dto;
      const set = await repo.save(repo.create({ ...existing, ...header, objectDocument: dto.objectDocument ?? null, methodDocument: dto.methodDocument ?? null }));
      const old = existing ? await manager.getRepository(RequirementSetItem).find({ where: { setId: set.id }, order: { position: 'ASC' } }) : [];
      await manager.getRepository(RequirementSetItem).delete({ setId: set.id });
      await manager.getRepository(RequirementSetItem).insert(await this.rows(manager, set.id, items));
      const links = manager.getRepository(RequirementSetService);
      const oldServices = (await links.find({ where: { setId: set.id } })).map(({ serviceId, quantity }) => ({ serviceId, quantity }));
      if (services) await this.writeServices(manager, set.id, services);
      const limits = (list: { testId: string; low?: number | null; high?: number | null; text?: string | null }[]) =>
        list.map((i) => ({ testId: i.testId, low: i.low ?? null, high: i.high ?? null, text: i.text ?? null }));
      await this.audit.log(
        {
          userId: user.id,
          action: existing ? AuditAction.UPDATE : AuditAction.CREATE,
          module: AUDIT_MODULES.LAB_REPORTS,
          entity: 'RequirementSet',
          entityId: set.id,
          oldValue: existing ? { name: existing.name, objectDocument: existing.objectDocument, isActive: existing.isActive, items: limits(old), services: oldServices } : undefined,
          newValue: { name: set.name, objectDocument: set.objectDocument, isActive: set.isActive, items: limits(items), services: services ?? oldServices },
          description: `Requirements ${existing ? 'changed' : 'created'}: ${set.name}`,
          meta,
        },
        manager,
      );
      return set.id;
    });
    return this.findOne(savedId);
  }

  private async writeServices(manager: EntityManager, setId: string, services: NonNullable<SaveRequirementSetDto['services']>): Promise<void> {
    const known = await manager.getRepository(MedicalService).count({ where: { id: In(services.map((s) => s.serviceId)) } });
    if (known !== services.length) throw new BadRequestException('Xizmat topilmadi');
    await manager.getRepository(RequirementSetService).delete({ setId });
    if (services.length) await manager.getRepository(RequirementSetService).insert(services.map(({ serviceId, quantity }) => ({ setId, serviceId, quantity })));
  }

  private async rows(manager: EntityManager, setId: string, items: SaveRequirementSetDto['items']) {
    const tests = await manager.getRepository(LabTest).find({ where: { id: In(items.map((i) => i.testId)) } });
    const byId = new Map(tests.map((t) => [t.id, t]));
    return items.map((item, index) => {
      const test = byId.get(item.testId);
      if (!test) throw new BadRequestException('Unknown lab test');
      const isNumber = test.resultType === 'NUMBER';
      const low = isNumber ? (item.low ?? null) : null;
      const high = isNumber ? (item.high ?? null) : null;
      const text = isNumber ? null : (item.text ?? null);
      if (low != null && high != null && low > high) throw new BadRequestException(`«${test.name}»: quyi chegara yuqori chegaradan katta`);
      if (text && test.resultType === 'OPTION' && !test.options.some((o) => o.toLowerCase() === text.toLowerCase())) {
        throw new BadRequestException(`«${test.name}»: talab javob variantlaridan biri bo‘lishi kerak`);
      }
      return { setId, testId: test.id, position: index + 1, low, high, text };
    });
  }
}
