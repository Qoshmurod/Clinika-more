import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { runAsSystem } from '../../common/branch-scope/branch-scope';
import { AuditAction } from '../../common/constants/enums';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService, diffObjects } from '../audit/audit.service';
import { GeoService } from '../geo/geo.service';
import { BranchDirectory } from './branch-directory.service';
import { CreateBranchDto, UpdateBranchDto } from './dto/branch.dto';
import { Branch } from './entities/branch.entity';

export type BranchRow = Branch & { staffCount: number };

const AUDITED = ['code', 'name', 'regionId', 'districtId', 'address', 'phone', 'isActive'];

/** What a branch employee may know about branches: their own only. */
@Injectable()
export class BranchesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly directory: BranchDirectory,
    private readonly geo: GeoService,
    private readonly audit: AuditService,
  ) {}

  async findVisible(user: AuthUser): Promise<Branch[]> {
    const all = await this.directory.all();
    return user.branchId ? all.filter((b) => b.id === user.branchId) : all;
  }

  /** Management list of the super admin, with the number of active employees. */
  async findAll(): Promise<BranchRow[]> {
    this.directory.changed();
    const branches = await this.directory.all();
    const counts = await runAsSystem(() =>
      this.dataSource.query<{ branch_id: string; n: number }[]>(
        `SELECT branch_id, count(*)::int AS n FROM users WHERE status = 'ACTIVE' AND branch_id IS NOT NULL GROUP BY branch_id`,
      ),
    );
    const byId = new Map(counts.map((c) => [c.branch_id, c.n]));
    return branches.map((b) => ({ ...b, staffCount: byId.get(b.id) ?? 0 }));
  }

  async create(dto: CreateBranchDto, actor: AuthUser, meta: RequestMeta): Promise<Branch> {
    await this.geo.assertPlace(dto.regionId, dto.districtId);
    const branch = await this.dataSource.transaction(async (manager) => {
      await this.assertFree(manager, dto);
      const repo = manager.getRepository(Branch);
      const saved = await repo.save(repo.create(dto));
      await this.log(manager, AuditAction.CREATE, saved, { newValue: dto }, `Branch created: ${saved.name} (${saved.code})`, actor, meta);
      return saved;
    });
    this.directory.changed();
    return branch;
  }

  async update(id: string, dto: UpdateBranchDto, actor: AuthUser, meta: RequestMeta): Promise<Branch> {
    const branch = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Branch);
      const current = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!current) throw new NotFoundException('Branch not found');
      if (current.isMain && dto.isActive === false) throw new BadRequestException('The main branch cannot be closed');
      const before = { ...current };
      Object.assign(current, dto);
      // A new region without a district drops the old district, which belongs to another region
      if (dto.regionId !== undefined && dto.regionId !== before.regionId && dto.districtId === undefined) current.districtId = null;
      await this.geo.assertPlace(current.regionId, current.districtId);
      await this.assertFree(manager, current, id);
      const saved = await repo.save(current);
      const diff = diffObjects(before, saved, AUDITED);
      if (Object.keys(diff.newValue).length) {
        await this.log(manager, AuditAction.UPDATE, saved, diff, `Branch updated: ${saved.name} (${saved.code})`, actor, meta);
      }
      return saved;
    });
    this.directory.changed();
    return branch;
  }

  private async assertFree(manager: EntityManager, b: { code?: string; name?: string }, exceptId: string | null = null): Promise<void> {
    const taken = await manager
      .getRepository(Branch)
      .createQueryBuilder('b')
      .where('(b.code = :code OR lower(b.name) = lower(:name))', { code: b.code, name: b.name })
      .andWhere('(:exceptId::uuid IS NULL OR b.id <> :exceptId::uuid)', { exceptId })
      .getOne();
    if (taken) throw new ConflictException({ code: 'BRANCH_EXISTS', message: 'A branch with this code or name already exists' });
  }

  private log(
    manager: EntityManager,
    action: AuditAction,
    branch: Branch,
    values: { oldValue?: object; newValue?: object },
    description: string,
    actor: AuthUser,
    meta: RequestMeta,
  ): Promise<void> {
    return this.audit.log({ userId: actor.id, action, module: AUDIT_MODULES.BRANCHES, entity: 'Branch', entityId: branch.id, ...values, description, meta }, manager);
  }
}
