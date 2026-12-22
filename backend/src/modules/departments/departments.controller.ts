import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { HeadOfficeOnly } from '../../common/branch-scope/branch.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { DepartmentsService } from './departments.service';
import { CreateDepartmentDto, DepartmentQueryDto, UpdateDepartmentDto } from './dto/department.dto';

@ApiTags('Departments')
@ApiBearerAuth()
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  @Get()
  findAll(@Query() query: DepartmentQueryDto) {
    return this.departments.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.departments.findOne(id);
  }

  @HeadOfficeOnly()
  @Post()
  @Permissions('SERVICES_MANAGE')
  create(@Body() dto: CreateDepartmentDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.departments.create(dto, user.id, meta);
  }

  @HeadOfficeOnly()
  @Patch(':id')
  @Permissions('SERVICES_MANAGE')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDepartmentDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.departments.update(id, dto, user.id, meta);
  }

  @HeadOfficeOnly()
  @Delete(':id')
  @Permissions('SERVICES_MANAGE')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.departments.deactivate(id, user.id, meta);
  }
}
