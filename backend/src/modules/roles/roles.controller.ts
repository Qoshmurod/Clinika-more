import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AnyBranch } from '../../common/branch-scope/branch.decorators';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { CreateRoleDto, UpdateRoleDto } from './dto/role.dto';
import { RolesService } from './roles.service';

@ApiTags('Roles')
@ApiBearerAuth()
@Roles(Role.SUPER_ADMIN)
@AnyBranch()
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @ApiOperation({ summary: 'All roles with their permission codes and user count' })
  findAll() {
    return this.roles.findAll();
  }

  @Post()
  create(@Body() dto: CreateRoleDto, @CurrentUser() actor: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.roles.create(dto, actor, meta);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Rename / describe; `permissions`, when given, replace the whole set' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRoleDto, @CurrentUser() actor: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.roles.update(id, dto, actor, meta);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a role; its users are left without a role' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.roles.remove(id, actor, meta);
  }
}
