import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AnyBranch } from '../../common/branch-scope/branch.decorators';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { BranchesService } from './branches.service';
import { CreateBranchDto, UpdateBranchDto } from './dto/branch.dto';

@ApiTags('Branches')
@ApiBearerAuth()
@AnyBranch()
@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Get()
  @ApiOperation({ summary: 'Branches the caller may work in: all for the head office, their own for a branch employee' })
  findVisible(@CurrentUser() user: AuthUser) {
    return this.branches.findVisible(user);
  }

  @Get('manage')
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'All branches with the number of active employees' })
  findAll() {
    return this.branches.findAll();
  }

  @Post()
  @Roles(Role.SUPER_ADMIN)
  create(@Body() dto: CreateBranchDto, @CurrentUser() actor: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.branches.create(dto, actor, meta);
  }

  @Patch(':id')
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Edit, close (isActive = false) or reopen a branch. A closed branch keeps its data; its employees cannot work' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBranchDto, @CurrentUser() actor: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.branches.update(id, dto, actor, meta);
  }
}
