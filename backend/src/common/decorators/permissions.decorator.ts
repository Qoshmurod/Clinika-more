import { SetMetadata } from '@nestjs/common';
import { PermissionCode } from '../permissions/permissions.catalog';

export const PERMISSIONS_KEY = 'permissions';
/** Any one of the listed codes is enough; super admin always passes. Combines with `@Roles` as OR. */
export const Permissions = (...codes: PermissionCode[]): MethodDecorator & ClassDecorator => SetMetadata(PERMISSIONS_KEY, codes);
