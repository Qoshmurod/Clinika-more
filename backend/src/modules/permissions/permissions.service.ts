import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike } from '../../common/dto/pagination-query.dto';
import { inCatalogOrder, PermissionCode, PERMISSIONS, PermissionSection } from '../../common/permissions/permissions.catalog';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { RealtimeService } from '../realtime/realtime.service';
import { User } from '../users/entities/user.entity';
import { CustomRole } from '../roles/entities/role.entity';
import { hiddenFrom } from '../users/domain/staff-rules';
import { AssignableRole, canAssignRole, checkGrant, checkRoleAssignment, visibleToGranter } from './domain/grant-rules';
import { GrantDto, PermissionUsersQueryDto, SetRoleDto } from './dto/grant.dto';
import { RolePermission } from '../roles/entities/role-permission.entity';
import { UserPermission } from './entities/user-permission.entity';
import { PERMISSION_ACCOUNT_TYPES } from './user-access';

export interface CatalogItem {
  section: PermissionSection;
  code: PermissionCode;
  labelUz: string;
  labelRu: string;
  labelEn: string;
  labelTr: string;
}

export interface PermissionUserRow {
  id: string;
  login: string;
  firstName: string;
  lastName: string;
  role: User['role'];
  roleId: string | null;
  roleName: string | null;
  rolePermissions: PermissionCode[];
  grants: { permission: PermissionCode; canGrant: boolean }[];
}

export interface AssignableRoleItem extends AssignableRole {
  id: string;
  name: string;
  description: string | null;
}

const toAssignable = (role: CustomRole): AssignableRoleItem => ({
  id: role.id,
  name: role.name,
  description: role.description,
  permissions: inCatalogOrder((role.permissions ?? []).map((p) => p.permission)),
  grantable: inCatalogOrder((role.permissions ?? []).filter((p) => p.canGrant).map((p) => p.permission)),
});

/**
 * Direct grants on top of roles (spec §3.6) and role assignment: super admin or a delegate — a holder of `canGrant`
 * codes, from a direct grant or from their role.
 */
@Injectable()
export class PermissionsService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
  ) {}

  catalog(): CatalogItem[] {
    return PERMISSIONS.map(({ section, code, labelUz, labelRu, labelEn, labelTr }) => ({ section, code, labelUz, labelRu, labelEn, labelTr }));
  }

  /** STAFF / DOCTOR accounts with their role codes and direct grants — for a delegate only the codes they may grant (M4). */
  async findUsers(query: PermissionUsersQueryDto, actor: AuthUser): Promise<Paginated<PermissionUserRow>> {
    this.assertCanGrantSomething(actor);
    const qb = this.users
      .createQueryBuilder('u')
      .leftJoinAndSelect('u.customRole', 'r')
      .leftJoinAndSelect('r.permissions', 'rp')
      .where('u.role IN (:...types)', { types: PERMISSION_ACCOUNT_TYPES });
    if (actor.branchId) qb.andWhere('u.branchId IS NOT NULL');
    if (query.search) {
      qb.andWhere("(u.login ILIKE :s ESCAPE '\\' OR u.firstName ILIKE :s ESCAPE '\\' OR u.lastName ILIKE :s ESCAPE '\\')", {
        s: `%${escapeLike(query.search)}%`,
      });
    }
    qb.orderBy('u.lastName', 'ASC').addOrderBy('u.firstName', 'ASC').addOrderBy('u.id', 'ASC').skip(query.skip).take(query.limit);
    const [users, total] = await qb.getManyAndCount();
    const rows = await this.buildRows(this.dataSource.manager, users);
    return paginated(rows.map((r) => visibleToGranter(r, actor)), total, query.page, query.limit);
  }

  async setGrant(userId: string, dto: GrantDto, actor: AuthUser, meta: RequestMeta): Promise<PermissionUserRow> {
    this.assertCanGrantSomething(actor);
    await this.dataSource.transaction(async (manager) => {
      // Locking the target serialises concurrent grant changes of the same user
      const target = await manager.getRepository(User).findOne({ where: { id: userId }, lock: { mode: 'pessimistic_write' } });
      if (!target || hiddenFrom(actor, target)) throw new NotFoundException('User not found');
      const repo = manager.getRepository(UserPermission);
      const existing = await repo.findOne({ where: { userId, permission: dto.permission } });
      checkGrant(actor, target, existing, dto);
      const audit = { userId: actor.id, module: AUDIT_MODULES.PERMISSIONS, entity: 'UserPermission', entityId: userId, meta };

      if (!dto.enabled) {
        if (!existing) return;
        await repo.delete({ userId, permission: dto.permission });
        await this.audit.log(
          {
            ...audit,
            action: AuditAction.REVOKE,
            oldValue: { permission: dto.permission, canGrant: existing.canGrant },
            description: `${dto.permission} revoked from ${target.login}`,
          },
          manager,
        );
        return;
      }
      // Only a super admin reaches here with canGrant set (checkGrant); omitted → keep the current flag
      const canGrant = dto.canGrant ?? existing?.canGrant ?? false;
      if (existing && existing.canGrant === canGrant) return;
      if (existing) await repo.update({ userId, permission: dto.permission }, { canGrant, grantedById: actor.id });
      else await repo.insert({ userId, permission: dto.permission, canGrant, grantedById: actor.id });
      await this.audit.log(
        {
          ...audit,
          action: AuditAction.GRANT,
          oldValue: existing ? { permission: dto.permission, canGrant: existing.canGrant } : null,
          newValue: { permission: dto.permission, canGrant },
          description: `${dto.permission}${canGrant ? ' (can grant)' : ''} granted to ${target.login}`,
        },
        manager,
      );
    });
    await this.realtime.usersChanged([userId]);
    const user = await this.users.findOne({ where: { id: userId }, relations: { customRole: { permissions: true } } });
    const [row] = await this.buildRows(this.dataSource.manager, [user!]);
    return visibleToGranter(row, actor);
  }

  /** Roles the actor may assign: a super admin all, a delegate those within their `grantable` (see `canAssignRole`). */
  async assignableRoles(actor: AuthUser): Promise<AssignableRoleItem[]> {
    this.assertCanGrantSomething(actor);
    const roles = await this.dataSource.getRepository(CustomRole).find({ relations: { permissions: true }, order: { name: 'ASC' } });
    return roles.map(toAssignable).filter((role) => canAssignRole(actor, role));
  }

  /** Set (or clear) the role of a STAFF / DOCTOR account — super admin or a delegate (`checkRoleAssignment`). */
  async setRole(userId: string, dto: SetRoleDto, actor: AuthUser, meta: RequestMeta): Promise<PermissionUserRow> {
    this.assertCanGrantSomething(actor);
    await this.dataSource.transaction(async (manager) => {
      // Locking the target serialises concurrent changes of the same user (grants lock the same row)
      const target = await manager.getRepository(User).findOne({ where: { id: userId }, lock: { mode: 'pessimistic_write' } });
      if (!target || hiddenFrom(actor, target)) throw new NotFoundException('User not found');
      if (target.roleId === dto.roleId) return;
      const loadRole = async (id: string | null): Promise<CustomRole | null> => {
        if (!id) return null;
        // FOR SHARE: a concurrent edit of the role's permission set (FOR UPDATE) waits until this assignment commits
        const role = await manager.getRepository(CustomRole).findOne({ where: { id }, lock: { mode: 'pessimistic_read' } });
        if (role) role.permissions = await manager.getRepository(RolePermission).find({ where: { roleId: id } });
        return role;
      };
      const current = await loadRole(target.roleId);
      const next = await loadRole(dto.roleId);
      if (dto.roleId && !next) throw new NotFoundException('Role not found');
      checkRoleAssignment(actor, target, current && toAssignable(current), next && toAssignable(next));
      await manager.getRepository(User).update(userId, { roleId: dto.roleId });
      await this.audit.log(
        {
          userId: actor.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.PERMISSIONS,
          entity: 'User',
          entityId: userId,
          oldValue: { roleId: target.roleId, roleName: current?.name ?? null },
          newValue: { roleId: dto.roleId, roleName: next?.name ?? null },
          description: `Role of ${target.login}: ${current?.name ?? '—'} → ${next?.name ?? '—'}`,
          meta,
        },
        manager,
      );
    });
    await this.realtime.usersChanged([userId]);
    const user = await this.users.findOne({ where: { id: userId }, relations: { customRole: { permissions: true } } });
    const [row] = await this.buildRows(this.dataSource.manager, [user!]);
    return visibleToGranter(row, actor);
  }

  private async buildRows(manager: EntityManager, users: User[]): Promise<PermissionUserRow[]> {
    const grants = users.length
      ? await manager.getRepository(UserPermission).find({ where: { userId: In(users.map((u) => u.id)) } })
      : [];
    return users.map((u) => {
      const own = new Map(grants.filter((g) => g.userId === u.id).map((g) => [g.permission, g.canGrant]));
      return {
        id: u.id,
        login: u.login,
        firstName: u.firstName,
        lastName: u.lastName,
        role: u.role,
        roleId: u.roleId,
        roleName: u.customRole?.name ?? null,
        rolePermissions: inCatalogOrder((u.customRole?.permissions ?? []).map((p) => p.permission)),
        grants: inCatalogOrder(own.keys()).map((permission) => ({ permission, canGrant: own.get(permission) ?? false })),
      };
    });
  }

  private assertCanGrantSomething(actor: AuthUser): void {
    if (!actor.isSuperAdmin && actor.grantable.length === 0) throw new ForbiddenException('You cannot grant permissions');
  }
}
