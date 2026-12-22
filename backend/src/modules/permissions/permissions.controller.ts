import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AnyBranch } from '../../common/branch-scope/branch.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { GrantDto, PermissionUsersQueryDto, SetRoleDto } from './dto/grant.dto';
import { PermissionsService } from './permissions.service';

/** No route metadata: the catalog is for everyone; grants are checked in the service (super admin or a delegate). */
@ApiTags('Permissions')
@ApiBearerAuth()
@AnyBranch()
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly permissions: PermissionsService) {}

  @Get('catalog')
  @ApiOperation({ summary: 'The 27 permission codes with section and uz/ru/en/tr labels (labelUz, labelRu, labelEn, labelTr)' })
  catalog() {
    return this.permissions.catalog();
  }

  @Get('users')
  @ApiOperation({ summary: 'STAFF / DOCTOR accounts with role codes and direct grants (super admin or a delegate)' })
  users(@Query() query: PermissionUsersQueryDto, @CurrentUser() actor: AuthUser) {
    return this.permissions.findUsers(query, actor);
  }

  @Get('roles')
  @ApiOperation({ summary: 'Roles the caller may assign (super admin: all; a delegate: roles within their grantable codes that let no one re-grant)' })
  roles(@CurrentUser() actor: AuthUser) {
    return this.permissions.assignableRoles(actor);
  }

  @Put('users/:userId/role')
  @ApiOperation({ summary: 'Set or clear (null) the role of a STAFF / DOCTOR account (super admin or a delegate)' })
  setRole(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: SetRoleDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.permissions.setRole(userId, dto, actor, meta);
  }

  @Put('users/:userId')
  @ApiOperation({ summary: 'Grant / revoke one direct permission; `canGrant` — super admin only' })
  setGrant(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: GrantDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.permissions.setGrant(userId, dto, actor, meta);
  }
}
