import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AnyBranch, HeadOfficeOnly } from '../../common/branch-scope/branch.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { CreateServiceDto, ServiceDoctorsDto, ServiceQueryDto, UpdateServiceDto } from './dto/service.dto';
import { ServicesService } from './services.service';

@ApiTags('Services')
@ApiBearerAuth()
@Controller('services')
export class ServicesController {
  constructor(private readonly services: ServicesService) {}

  @Get()
  findAll(@Query() query: ServiceQueryDto) {
    return this.services.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.services.findOne(id);
  }

  @HeadOfficeOnly()
  @Post()
  @Permissions('SERVICES_MANAGE')
  create(@Body() dto: CreateServiceDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.services.create(dto, user.id, meta);
  }

  @HeadOfficeOnly()
  @Patch(':id')
  @Permissions('SERVICES_MANAGE')
  @ApiOperation({ summary: 'Update service; a price change is recorded in price history and audit' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateServiceDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.services.update(id, dto, user.id, meta);
  }

  @HeadOfficeOnly()
  @Delete(':id')
  @Permissions('SERVICES_MANAGE')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.services.deactivate(id, user.id, meta);
  }

  @AnyBranch()
  @Put(':id/doctors')
  @Permissions('SERVICES_MANAGE')
  setDoctors(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ServiceDoctorsDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.services.setDoctors(id, dto.doctorIds, user.id, meta);
  }

  @Get(':id/price-history')
  @Permissions('SERVICES_MANAGE')
  priceHistory(@Param('id', ParseUUIDPipe) id: string) {
    return this.services.priceHistory(id);
  }
}
