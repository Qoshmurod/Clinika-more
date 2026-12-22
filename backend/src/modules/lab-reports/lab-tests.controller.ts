import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HeadOfficeOnly } from '../../common/branch-scope/branch.decorators';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { CreateLabTestDto, LabTestQueryDto, SetServiceTestsDto, UpdateLabTestDto } from './dto/lab-test.dto';
import { LabTestsService } from './lab-tests.service';

@ApiTags('Lab tests (indicators)')
@ApiBearerAuth()
@Roles(Role.DOCTOR)
@Permissions('LAB_TESTS_MANAGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE', 'SERVICES_MANAGE')
@Controller('lab-tests')
export class LabTestsController {
  constructor(private readonly tests: LabTestsService) {}

  @Get()
  @ApiOperation({ summary: 'Indicators with reference ranges and the services that include them: search, active, serviceId' })
  findAll(@Query() query: LabTestQueryDto) {
    return this.tests.findAll(query);
  }

  @Get('by-service/:serviceId')
  @ApiOperation({ summary: 'The indicators of a service in print order' })
  forService(@Param('serviceId', ParseUUIDPipe) serviceId: string) {
    return this.tests.forService(serviceId);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.tests.findOne(id);
  }

  @HeadOfficeOnly()
  @Post()
  @Roles()
  @Permissions('LAB_TESTS_MANAGE')
  @ApiOperation({ summary: 'Create an indicator (with ranges). 409 LAB_TEST_CODE_TAKEN' })
  create(@Body() dto: CreateLabTestDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.tests.create(dto, user, meta);
  }

  @HeadOfficeOnly()
  @Patch(':id')
  @Roles()
  @Permissions('LAB_TESTS_MANAGE')
  @ApiOperation({ summary: 'Edit; `ranges` replaces all ranges when given. Results already entered keep their snapshot' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLabTestDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.tests.update(id, dto, user, meta);
  }

  @HeadOfficeOnly()
  @Put('by-service/:serviceId')
  @Roles()
  @Permissions('LAB_TESTS_MANAGE')
  @ApiOperation({ summary: 'Set the indicators of a service (order = print order)' })
  setServiceTests(@Param('serviceId', ParseUUIDPipe) serviceId: string, @Body() dto: SetServiceTestsDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.tests.setServiceTests(serviceId, dto, user, meta);
  }
}
