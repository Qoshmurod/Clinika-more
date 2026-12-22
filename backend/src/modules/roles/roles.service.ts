import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { inCatalogOrder, PermissionCode } from '../../common/permissions/permissions.catalog';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { isUniqueViolation } from '../../common/utils/pg-error.util';
import { assertDepartmentsExist } from '../../common/permissions/payment-scope';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService, diffObjects } from '../audit/audit.service';
import { RealtimeService } from '../realtime/realtime.service';
import { User } from '../users/entities/user.entity';
import { CreateRoleDto, UpdateRoleDto } from './dto/role.dto';
import { RolePermission } from './entities/role-permission.entity';
import { CustomRole } from './entities/role.entity';

export type RoleView = Omit<CustomRole, 'permissions'> & { permissions: PermissionCode[]; grantable: PermissionCode[]; userCount: number; departmentIds: string[] };

const NAME_INDEX = 'uq_roles_name';
const FIELDS = ['name', 'description', 'permissions', 'grantable', 'departmentIds'];

const codesOf = (role: CustomRole): PermissionCode[] => inCatalogOrder((role.permissions ?? []).map((p) => p.permission));
const grantableOf = (role: CustomRole): PermissionCode[] =>
  inCatalogOrder((role.permissions ?? []).filter((p) => p.canGrant).map((p) => p.permission));

/** A role can only let its holders pass on codes it gives them. */
const assertGrantableWithin = (grantable: readonly PermissionCode[], permissions: readonly PermissionCode[]): void => {
  const outside = grantable.filter((c) => !permissions.includes(c));
  if (outside.length) throw new BadRequestException(`grantable codes must be in permissions: ${outside.join(', ')}`);
};

/** Roles CRUD — super admin only (spec §3.6). Deleting a role leaves its users without one (FK ON DELETE SET NULL). */
@Injectable()
export class RolesService {
  constructor(
    @InjectRepository(CustomRole) private readonly repo: Repository<CustomRole>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
  ) {}

  async findAll(): Promise<RoleView[]> {
    const roles = await this.repo.find({ relations: { permissions: true }, order: { name: 'ASC' } });
    const counts: { roleId: string; count: string }[] = await this.dataSource
      .getRepository(User)
      .createQueryBuilder('u')
      .select('u.roleId', 'roleId')
      .addSelect('COUNT(*)', 'count')
      .where('u.roleId IS NOT NULL')
      .groupBy('u.roleId')
      .getRawMany();
    const byRole = new Map(counts.map((c) => [c.roleId, Number(c.count)]));
    const deps: { role_id: string; department_id: string }[] = await this.dataSource.query(
      'SELECT role_id, department_id FROM role_departments ORDER BY department_id',
    );
    return roles.map((role) =>
      this.present(role, byRole.get(role.id) ?? 0, deps.filter((d) => d.role_id === role.id).map((d) => d.department_id)),
    );
  }

  async findOne(id: string, manager: EntityManager = this.dataSource.manager): Promise<RoleView> {
    const role = await manager.getRepository(CustomRole).findOne({ where: { id }, relations: { permissions: true } });
    if (!role) throw new NotFoundException('Role not found');
    const userCount = await manager.getRepository(User).count({ where: { roleId: id } });
    return this.present(role, userCount, await this.departmentsOf(manager, id));
  }

  async create(dto: CreateRoleDto, actor: AuthUser, meta: RequestMeta): Promise<RoleView> {
    this.assertSuperAdmin(actor);
    const grantable = inCatalogOrder(dto.grantable ?? []);
    assertGrantableWithin(grantable, dto.permissions);
    await this.assertNameFree(dto.name);
    const id = await this.unique(() =>
      this.dataSource.transaction(async (manager) => {
        const role = await manager
          .getRepository(CustomRole)
          .save(manager.getRepository(CustomRole).create({ name: dto.name, description: dto.description ?? null, isSystem: false }));
        await this.replacePermissions(manager, role.id, dto.permissions, grantable);
        await this.replaceDepartments(manager, role.id, dto.departmentIds ?? []);
        await this.audit.log(
          {
            userId: actor.id,
            action: AuditAction.CREATE,
            module: AUDIT_MODULES.ROLES,
            entity: 'Role',
            entityId: role.id,
            newValue: { name: role.name, description: role.description, permissions: dto.permissions, grantable, departmentIds: dto.departmentIds ?? [] },
            description: `Role created: ${role.name}`,
            meta,
          },
          manager,
        );
        return role.id;
      }),
    );
    return this.findOne(id);
  }

  async update(id: string, dto: UpdateRoleDto, actor: AuthUser, meta: RequestMeta): Promise<RoleView> {
    this.assertSuperAdmin(actor);
    if (dto.name !== undefined) await this.assertNameFree(dto.name, id);
    await this.unique(() =>
      this.dataSource.transaction(async (manager) => {
        // Row lock serialises concurrent edits of the same role (its permission set is replaced as a whole)
        const role = await manager.getRepository(CustomRole).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
        if (!role) throw new NotFoundException('Role not found');
        role.permissions = await manager.getRepository(RolePermission).find({ where: { roleId: id } });
        const before = {
          name: role.name,
          description: role.description,
          permissions: codesOf(role),
          grantable: grantableOf(role),
          departmentIds: await this.departmentsOf(manager, id),
        };
        const permissions = dto.permissions ? inCatalogOrder(dto.permissions) : before.permissions;
        // Omitted `grantable` keeps the current flags of the codes the role still has
        const grantable = dto.grantable ? inCatalogOrder(dto.grantable) : before.grantable.filter((c) => permissions.includes(c));
        assertGrantableWithin(grantable, permissions);
        const after = {
          name: dto.name ?? role.name,
          description: dto.description !== undefined ? dto.description : role.description,
          permissions,
          grantable,
          departmentIds: dto.departmentIds ? [...new Set(dto.departmentIds)].sort() : before.departmentIds,
        };
        await manager.getRepository(CustomRole).update(id, { name: after.name, description: after.description });
        if (dto.permissions || dto.grantable) await this.replacePermissions(manager, id, permissions, grantable);
        if (dto.departmentIds) await this.replaceDepartments(manager, id, after.departmentIds);
        const diff = diffObjects(before, after, FIELDS);
        if (Object.keys(diff.newValue).length) {
          await this.audit.log(
            {
              userId: actor.id,
              action: AuditAction.UPDATE,
              module: AUDIT_MODULES.ROLES,
              entity: 'Role',
              entityId: id,
              ...diff,
              description: `Role updated: ${after.name}`,
              meta,
            },
            manager,
          );
        }
      }),
    );
    if (dto.permissions) await this.realtime.usersChanged(await this.holdersOf(id));
    return this.findOne(id);
  }

  async remove(id: string, actor: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    this.assertSuperAdmin(actor);
    const holders = await this.holdersOf(id);
    await this.dataSource.transaction(async (manager) => {
      const role = await this.findOne(id, manager);
      await manager.getRepository(CustomRole).delete(id);
      await this.audit.log(
        {
          userId: actor.id,
          action: AuditAction.DELETE,
          module: AUDIT_MODULES.ROLES,
          entity: 'Role',
          entityId: id,
          oldValue: { name: role.name, permissions: role.permissions, grantable: role.grantable, userCount: role.userCount },
          description: `Role deleted: ${role.name} (${role.userCount} user(s) left without a role)`,
          meta,
        },
        manager,
      );
    });
    await this.realtime.usersChanged(holders);
    return { ok: true };
  }

  private async holdersOf(roleId: string): Promise<string[]> {
    return (await this.dataSource.getRepository(User).find({ where: { roleId }, select: { id: true } })).map((u) => u.id);
  }

  private present(role: CustomRole, userCount: number, departmentIds: string[] = []): RoleView {
    return { ...role, permissions: codesOf(role), grantable: grantableOf(role), userCount, departmentIds };
  }

  private async departmentsOf(manager: EntityManager, roleId: string): Promise<string[]> {
    const rows: { department_id: string }[] = await manager.query(
      'SELECT department_id FROM role_departments WHERE role_id = $1 ORDER BY department_id',
      [roleId],
    );
    return rows.map((r) => r.department_id);
  }

  private async replaceDepartments(manager: EntityManager, roleId: string, ids: string[]): Promise<void> {
    const unique = [...new Set(ids)];
    await assertDepartmentsExist(manager, unique);
    await manager.query('DELETE FROM role_departments WHERE role_id = $1', [roleId]);
    if (unique.length) await manager.query('INSERT INTO role_departments (role_id, department_id) SELECT $1, unnest($2::uuid[])', [roleId, unique]);
  }

  private async replacePermissions(manager: EntityManager, roleId: string, codes: PermissionCode[], grantable: PermissionCode[]): Promise<void> {
    const repo = manager.getRepository(RolePermission);
    await repo.delete({ roleId });
    const unique = [...new Set(codes)];
    if (unique.length) await repo.insert(unique.map((permission) => ({ roleId, permission, canGrant: grantable.includes(permission) })));
  }

  // The route is super-admin-only already; checked again so no future decorator change can open it.
  private assertSuperAdmin(actor: AuthUser): void {
    if (!actor.isSuperAdmin) throw new ForbiddenException('Only a super admin can manage roles');
  }

  private async assertNameFree(name: string, exceptId?: string): Promise<void> {
    const qb = this.repo.createQueryBuilder('r').where('lower(r.name) = lower(:name)', { name });
    if (exceptId) qb.andWhere('r.id <> :id', { id: exceptId });
    if (await qb.getExists()) throw new ConflictException('A role with this name already exists');
  }

  /** A concurrent create/rename with the same name loses on the unique index → same 409 as the pre-check. */
  private async unique<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (isUniqueViolation(error, NAME_INDEX)) throw new ConflictException('A role with this name already exists');
      throw error;
    }
  }
}
