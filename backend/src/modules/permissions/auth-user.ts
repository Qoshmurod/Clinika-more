import { EntityManager } from 'typeorm';
import { Role } from '../../common/constants/enums';
import { AuthUser } from '../../common/types/auth.types';
import { User } from '../users/entities/user.entity';
import { resolveUserAccess, USER_ACCESS_RELATIONS } from './user-access';

/** Load `User` with these relations for `authUserOf`. */
export const AUTH_USER_RELATIONS = { doctor: true, ...USER_ACCESS_RELATIONS } as const;

/** Who is acting and what they may do right now, for an HTTP request and for the staff bot alike. */
export const authUserOf = async (manager: EntityManager, user: User, mustSetupTwoFactor: boolean): Promise<AuthUser> => {
  const access = await resolveUserAccess(manager, user);
  return {
    id: user.id,
    login: user.login,
    role: user.role,
    firstName: user.firstName,
    lastName: user.lastName,
    mustChangePassword: user.mustChangePassword,
    mustSetupTwoFactor,
    doctorId: user.doctor?.id ?? null,
    branchId: user.branchId,
    isSuperAdmin: user.role === Role.SUPER_ADMIN,
    permissions: access.permissions,
    grantable: access.grantable,
    roleId: user.roleId,
    roleName: access.roleName,
    paymentDepartments: [...new Set([...access.roleDepartmentIds, ...access.departmentIds])],
  };
};
