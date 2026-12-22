import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { Role } from '../constants/enums';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { hasAnyPermission } from '../permissions/effective-permissions';
import { PermissionCode } from '../permissions/permissions.catalog';
import { AuthUser } from '../types/auth.types';

interface AccessRule {
  roles?: Role[];
  permissions?: PermissionCode[];
}

/**
 * Spec §3.4. No `@Roles`/`@Permissions` → any authenticated user. Otherwise access is granted when the account type
 * is listed in `@Roles` OR (`@Permissions` is set and the user is super admin or holds any listed code).
 * Super admin passes `@Permissions` only — `@Roles(Role.DOCTOR)` stays doctor-only.
 * The handler's metadata, when present, replaces the class-level rule (no OR across levels).
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const handler = context.getHandler();
    const controller = context.getClass();
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [handler, controller])) return true;
    const rule = this.ruleOf(handler) ?? this.ruleOf(controller);
    if (!rule) return true;
    const user = context.switchToHttp().getRequest<Request & { user?: AuthUser }>().user;
    if (user && rule.roles?.includes(user.role)) return true;
    if (user && rule.permissions?.length && hasAnyPermission(user, rule.permissions)) return true;
    throw new ForbiddenException('You do not have permission to perform this action');
  }

  private ruleOf(target: Parameters<Reflector['get']>[1]): AccessRule | null {
    const roles = this.reflector.get<Role[] | undefined>(ROLES_KEY, target);
    const permissions = this.reflector.get<PermissionCode[] | undefined>(PERMISSIONS_KEY, target);
    if (!roles?.length && !permissions?.length) return null;
    return { roles, permissions };
  }
}
