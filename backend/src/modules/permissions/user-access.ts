import { EntityManager } from 'typeorm';
import { Role } from '../../common/constants/enums';
import { EffectivePermissions, resolveEffective } from '../../common/permissions/effective-permissions';
import { CustomRole } from '../roles/entities/role.entity';
import { User } from '../users/entities/user.entity';
import { UserPermission } from './entities/user-permission.entity';

export interface UserAccess extends EffectivePermissions {
  roleName: string | null;
  /** Payment departments from the role / set on the account itself. */
  roleDepartmentIds: string[];
  departmentIds: string[];
}

/** Account types that carry a permission role and direct grants (spec D1/D2). */
export const PERMISSION_ACCOUNT_TYPES: readonly Role[] = [Role.STAFF, Role.DOCTOR];

/** Load `User` with these relations so `resolveUserAccess` needs only one more query (the direct grants). */
export const USER_ACCESS_RELATIONS = { customRole: { permissions: true } } as const;

/** Effective permissions of a user: role permissions ∪ direct grants, resolved against the catalog. */
export const resolveUserAccess = async (manager: EntityManager, user: User): Promise<UserAccess> => {
  if (!PERMISSION_ACCOUNT_TYPES.includes(user.role)) {
    return { ...resolveEffective({ role: user.role, rolePermissions: [], grants: [] }), roleName: null, roleDepartmentIds: [], departmentIds: [] };
  }
  let role = user.customRole;
  if (user.roleId && !role?.permissions) {
    role = await manager.getRepository(CustomRole).findOne({ where: { id: user.roleId }, relations: { permissions: true } });
  }
  const grants = await manager
    .getRepository(UserPermission)
    .find({ where: { userId: user.id }, select: { userId: true, permission: true, canGrant: true } });
  const effective = resolveEffective({
    role: user.role,
    rolePermissions: role?.permissions?.map((p) => p.permission) ?? [],
    roleGrantable: role?.permissions?.filter((p) => p.canGrant).map((p) => p.permission) ?? [],
    grants,
  });
  const roleDeps: { department_id: string }[] = user.roleId
    ? await manager.query('SELECT department_id FROM role_departments WHERE role_id = $1 ORDER BY department_id', [user.roleId])
    : [];
  const ownDeps: { department_id: string }[] = await manager.query(
    'SELECT department_id FROM user_departments WHERE user_id = $1 ORDER BY department_id',
    [user.id],
  );
  return {
    ...effective,
    roleName: role?.name ?? null,
    roleDepartmentIds: roleDeps.map((d) => d.department_id),
    departmentIds: ownDeps.map((d) => d.department_id),
  };
};
