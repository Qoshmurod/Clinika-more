import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AnyBranch } from '../../common/branch-scope/branch.decorators';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { LoginHistoryQueryDto } from '../login-history/dto/login-history-query.dto';
import { LoginHistoryService } from '../login-history/login-history.service';
import { TwoFactorService } from '../two-factor/two-factor.service';
import { CreateUserDto, ResetPasswordDto, UpdateUserDto, UserQueryDto } from './dto/user.dto';
import { UsersService } from './users.service';

@ApiTags('Users (staff)')
@ApiBearerAuth()
@Permissions('STAFF_VIEW')
@AnyBranch()
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly loginHistory: LoginHistoryService,
    private readonly twoFactor: TwoFactorService,
  ) {}

  @Get()
  findAll(@Query() query: UserQueryDto, @CurrentUser() viewer: AuthUser) {
    return this.users.findAll(query, viewer);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() viewer: AuthUser) {
    return this.users.findOne(id, viewer);
  }

  @Post()
  @Permissions('STAFF_MANAGE')
  @ApiOperation({ summary: 'Create employee (doctor profile required when role = DOCTOR)' })
  create(@Body() dto: CreateUserDto, @CurrentUser() actor: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.users.create(dto, actor, meta);
  }

  @Patch(':id')
  @Permissions('STAFF_MANAGE')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.users.update(id, dto, actor, meta);
  }

  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Set a temporary password; user must change it on next login' })
  resetPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResetPasswordDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.users.resetPassword(id, dto.newPassword, actor, meta);
  }

  @Post(':id/two-factor/reset')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Lost phone: disconnect the authenticator app and end all sessions of the employee' })
  resetTwoFactor(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.twoFactor.reset(id, actor, meta);
  }

  @Delete(':id')
  @Permissions('STAFF_MANAGE')
  @ApiOperation({ summary: 'Deactivate employee (soft delete) and revoke sessions' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.users.deactivate(id, actor, meta);
  }

  @Get(':id/login-history')
  async loginHistoryOf(@Param('id', ParseUUIDPipe) id: string, @Query() query: LoginHistoryQueryDto, @CurrentUser() viewer: AuthUser) {
    await this.users.assertVisible(id, viewer);
    return this.loginHistory.findAll(query, viewer, id);
  }
}
