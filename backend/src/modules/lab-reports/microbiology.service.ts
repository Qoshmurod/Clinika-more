import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { IsolateDto, SaveAntibioticDto, SaveOrganismDto } from './dto/microbiology.dto';
import { LabAntibiotic, LabIsolateSensitivity, LabOrganism, LabOrganismAntibiotic, LabReportIsolate, SensitivityCategory } from './entities/microbiology.entity';

export interface MicrobiologyCatalog {
  organisms: { id: string; name: string; isActive: boolean; isReportable: boolean; antibioticIds: string[] }[];
  antibiotics: { id: string; name: string; isActive: boolean }[];
}

export interface IsolateView {
  organismId: string;
  organismName: string;
  quantity: string | null;
  note: string | null;
  sensitivities: { antibioticId: string; antibioticName: string; zoneMm: number | null; mic: string | null; category: SensitivityCategory | null }[];
}

/** Bacteriology: the laboratory's own catalogs, and the microorganisms with their antibiotic sensitivity in a report. */
@Injectable()
export class MicrobiologyService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async catalog(): Promise<MicrobiologyCatalog> {
    const [organisms, antibiotics] = await Promise.all([
      this.dataSource.getRepository(LabOrganism).find({ relations: { panel: true }, order: { name: 'ASC' } }),
      this.dataSource.getRepository(LabAntibiotic).find({ order: { name: 'ASC' } }),
    ]);
    return {
      organisms: organisms.map((o) => ({ id: o.id, name: o.name, isActive: o.isActive, isReportable: o.isReportable, antibioticIds: [...o.panel!].sort((a, b) => a.position - b.position).map((p) => p.antibioticId) })),
      antibiotics: antibiotics.map(({ id, name, isActive }) => ({ id, name, isActive })),
    };
  }

  async saveAntibiotic(id: string | null, dto: SaveAntibioticDto, user: AuthUser, meta: RequestMeta): Promise<MicrobiologyCatalog> {
    await this.dataSource.transaction((manager) => this.saveNamed(manager, LabAntibiotic, id, dto, { ...dto }, user, meta));
    return this.catalog();
  }

  async saveOrganism(id: string | null, dto: SaveOrganismDto, user: AuthUser, meta: RequestMeta): Promise<MicrobiologyCatalog> {
    await this.dataSource.transaction(async (manager) => {
      const organismId = await this.saveNamed(manager, LabOrganism, id, dto, { ...dto }, user, meta);
      if (dto.isReportable !== undefined) await manager.getRepository(LabOrganism).update(organismId, { isReportable: dto.isReportable });
      if (!dto.antibioticIds) return;
      if ((await manager.getRepository(LabAntibiotic).count({ where: { id: In(dto.antibioticIds) } })) !== dto.antibioticIds.length) throw new BadRequestException('Antibiotik topilmadi');
      await manager.getRepository(LabOrganismAntibiotic).delete({ organismId });
      if (dto.antibioticIds.length) await manager.getRepository(LabOrganismAntibiotic).insert(dto.antibioticIds.map((antibioticId, i) => ({ organismId, antibioticId, position: i + 1 })));
    });
    return this.catalog();
  }

  async isolatesOf(reportIds: string[], manager: EntityManager = this.dataSource.manager): Promise<Map<string, IsolateView[]>> {
    const map = new Map<string, IsolateView[]>();
    if (!reportIds.length) return map;
    const rows = await manager.getRepository(LabReportIsolate).find({ where: { reportId: In(reportIds) }, relations: { sensitivities: true }, order: { position: 'ASC' } });
    for (const { reportId, organismId, organismName, quantity, note, sensitivities } of rows) {
      const view = {
        organismId,
        organismName,
        quantity,
        note,
        sensitivities: [...sensitivities!].sort((a, b) => a.position - b.position).map((s) => ({ antibioticId: s.antibioticId, antibioticName: s.antibioticName, zoneMm: s.zoneMm, mic: s.mic, category: s.category })),
      };
      map.set(reportId, [...(map.get(reportId) ?? []), view]);
    }
    return map;
  }

  /** Replaces the microorganisms of a draft. */
  async writeIsolates(manager: EntityManager, reportId: string, isolates: IsolateDto[]): Promise<void> {
    const names = async (entity: typeof LabOrganism | typeof LabAntibiotic, ids: string[]) =>
      new Map((await manager.getRepository<LabOrganism | LabAntibiotic>(entity).find({ where: { id: In([...new Set(ids)]) } })).map((x) => [x.id, x.name]));
    const organisms = await names(LabOrganism, isolates.map((i) => i.organismId));
    const antibiotics = await names(LabAntibiotic, isolates.flatMap((i) => i.sensitivities.map((s) => s.antibioticId)));
    await manager.getRepository(LabReportIsolate).delete({ reportId });
    for (const [index, isolate] of isolates.entries()) {
      const organismName = organisms.get(isolate.organismId);
      if (!organismName) throw new BadRequestException('Mikroorganizm topilmadi');
      const repo = manager.getRepository(LabReportIsolate);
      const { id: isolateId } = await repo.save(repo.create({ reportId, position: index + 1, organismId: isolate.organismId, organismName, quantity: isolate.quantity ?? null, note: isolate.note ?? null }));
      const rows = isolate.sensitivities.map((s, i) => {
        const antibioticName = antibiotics.get(s.antibioticId);
        if (!antibioticName) throw new BadRequestException('Antibiotik topilmadi');
        return { isolateId, antibioticId: s.antibioticId, position: i + 1, antibioticName, zoneMm: s.zoneMm ?? null, mic: s.mic ?? null, category: s.category ?? null };
      });
      if (rows.length) await manager.getRepository(LabIsolateSensitivity).insert(rows);
    }
  }

  /**
   * Before approval: a measured antibiotic needs its S / I / R, because the application does not work it out. Rows of
   * the panel that were never filled are dropped from a final result.
   */
  async finish(manager: EntityManager, reportId: string, preliminary: boolean): Promise<void> {
    const rows = await manager.getRepository(LabIsolateSensitivity).find({ where: { isolate: { reportId } } });
    const open = rows.filter((r) => !r.category && (r.zoneMm !== null || r.mic));
    if (open.length) throw new BadRequestException({ message: `S / I / R tanlanmagan: ${open.map((r) => r.antibioticName).join(', ')}`, code: 'SENSITIVITY_INCOMPLETE' });
    if (preliminary) return;
    await manager.query(`DELETE FROM lab_isolate_sensitivities s USING lab_report_isolates i WHERE i.id = s.isolate_id AND i.report_id = $1 AND s.category IS NULL`, [reportId]);
  }

  private async saveNamed(
    manager: EntityManager,
    entity: typeof LabOrganism | typeof LabAntibiotic,
    id: string | null,
    dto: SaveAntibioticDto,
    logged: Record<string, unknown>,
    user: AuthUser,
    meta: RequestMeta,
  ): Promise<string> {
    const repo = manager.getRepository<LabOrganism | LabAntibiotic>(entity);
    const old = id ? await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } }) : null;
    if (id && !old) throw new NotFoundException('Not found');
    const taken = repo.createQueryBuilder('x').where('lower(x.name) = lower(:name)', { name: dto.name });
    if (id) taken.andWhere('x.id <> :id', { id });
    if (await taken.getExists()) throw new ConflictException({ message: 'This name is already used', code: 'NAME_TAKEN' });
    const saved = await repo.save(repo.create({ ...old, name: dto.name, isActive: dto.isActive ?? old?.isActive ?? true }));
    await this.audit.log(
      {
        userId: user.id,
        action: old ? AuditAction.UPDATE : AuditAction.CREATE,
        module: AUDIT_MODULES.LAB_REPORTS,
        entity: entity.name,
        entityId: saved.id,
        oldValue: old ? { name: old.name, isActive: old.isActive } : undefined,
        newValue: logged,
        description: `${entity === LabOrganism ? 'Microorganism' : 'Antibiotic'} ${old ? 'changed' : 'added'}: ${saved.name}`,
        meta,
      },
      manager,
    );
    return saved.id;
  }
}
