import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HeadOfficeOnly } from '../../common/branch-scope/branch.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { CreateServicePackageDto, ServicePackageQueryDto, UpdateServicePackageDto } from './dto/service-package.dto';
import { ServicePackagesService } from './service-packages.service';

@ApiTags('Service packages')
@ApiBearerAuth()
@Permissions('SERVICES_VIEW', 'SERVICES_MANAGE', 'PAYMENTS_CREATE')
@Controller('service-packages')
export class ServicePackagesController {
  constructor(private readonly packages: ServicePackagesService) {}

  @Get()
  @ApiOperation({ summary: 'Packages with their services, list total and discount: search, active' })
  findAll(@Query() query: ServicePackageQueryDto) {
    return this.packages.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.packages.findOne(id);
  }

  @HeadOfficeOnly()
  @Post()
  @Permissions('SERVICES_MANAGE')
  @ApiOperation({ summary: 'Create (≥ 2 per-piece services). 409 PACKAGE_CODE_TAKEN' })
  create(@Body() dto: CreateServicePackageDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.packages.create(dto, user, meta);
  }

  @HeadOfficeOnly()
  @Patch(':id')
  @Permissions('SERVICES_MANAGE')
  @ApiOperation({ summary: 'Edit; `serviceIds` replaces the list. Payments made earlier keep their amounts' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateServicePackageDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.packages.update(id, dto, user, meta);
  }
}
