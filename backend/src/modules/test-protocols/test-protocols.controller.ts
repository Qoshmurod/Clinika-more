import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { HeadOfficeOnly, SystemScope } from '../../common/branch-scope/branch.decorators';
import { Public } from '../../common/decorators/public.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { sendFile } from '../../common/files/file-response.util';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { ReasonDto } from '../lab-reports/dto/lab-report.dto';
import { CreateTestProtocolDto, RequirementSetQueryDto, SaveProtocolServicesDto, SaveRequirementSetDto, SaveTestProtocolDto, TestProtocolQueryDto } from './dto/test-protocol.dto';
import { ProtocolServicesService } from './protocol-services.service';
import { RequirementSetsService } from './requirement-sets.service';
import { TestProtocolsService } from './test-protocols.service';

@ApiTags('Requirement sets')
@ApiBearerAuth()
@Permissions('LAB_TESTS_MANAGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE')
@Controller('requirement-sets')
export class RequirementSetsController {
  constructor(
    private readonly sets: RequirementSetsService,
    private readonly services: ProtocolServicesService,
  ) {}

  @Get('services')
  @ApiOperation({ summary: 'Lab services that can be linked: with reagent norms or an analyzer' })
  linkable() {
    return this.services.linkable();
  }

  @Get()
  @ApiOperation({ summary: 'Indicators and limits per kind of site sample: kind, active' })
  findAll(@Query() query: RequirementSetQueryDto) {
    return this.sets.findAll(query);
  }

  @HeadOfficeOnly()
  @Post()
  @Permissions('LAB_TESTS_MANAGE')
  create(@Body() dto: SaveRequirementSetDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.sets.save(null, dto, user, meta);
  }

  @HeadOfficeOnly()
  @Put(':id')
  @Permissions('LAB_TESTS_MANAGE')
  @ApiOperation({ summary: 'Replace the set. Protocols already started keep their own copy of the limits' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveRequirementSetDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.sets.save(id, dto, user, meta);
  }
}

@ApiTags('Test protocols')
@ApiBearerAuth()
@Permissions('LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE', 'LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE')
@Controller('test-protocols')
export class TestProtocolsController {
  constructor(private readonly protocols: TestProtocolsService) {}

  @Get()
  @ApiOperation({ summary: 'List: status (comma separated), dateFrom/dateTo (created), search (number, barcode, sample, act, organization)' })
  findAll(@Query() query: TestProtocolQueryDto) {
    return this.protocols.findAll(query);
  }

  @Get('waiting')
  @ApiOperation({ summary: 'Accepted site samples without a protocol, oldest first' })
  waiting(@Query() query: PaginationQueryDto) {
    return this.protocols.waiting(query);
  }

  @Public()
  @SystemScope()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('verify/:code')
  @ApiOperation({ summary: 'QR check (public): number, date, organization, sample name, approver. No values' })
  verify(@Param('code') code: string) {
    return this.protocols.verify(code);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.protocols.findOne(id);
  }

  @Get(':id/pdf')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'The approved document as issued, or a "not approved" preview' })
  async pdf(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, await this.protocols.file(id));
  }

  @Post()
  @Permissions('LAB_REPORTS_ENTER')
  @ApiOperation({ summary: 'Start the protocol of a site sample from a requirement set. 409 PROTOCOL_EXISTS' })
  create(@Body() dto: CreateTestProtocolDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.protocols.create(dto, user, meta);
  }

  @Put(':id')
  @Permissions('LAB_REPORTS_ENTER')
  @ApiOperation({ summary: 'Save details and values (DRAFT only); conformity is computed. 400 REPORT_VALUE' })
  save(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveTestProtocolDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.protocols.save(id, dto, user, meta);
  }

  @Put(':id/services')
  @Permissions('LAB_REPORTS_ENTER')
  @ApiOperation({ summary: 'Lab services done for the sample (DRAFT only), counted by the reagent norms. 400 REASON_REQUIRED, TOO_OLD, NO_STAGES' })
  saveServices(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveProtocolServicesDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.protocols.saveServices(id, dto, user, meta);
  }

  @Post(':id/submit')
  @Permissions('LAB_REPORTS_ENTER')
  @ApiOperation({ summary: 'Send to the lab head. 400 PROTOCOL_INCOMPLETE' })
  submit(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.protocols.submit(id, user, meta);
  }

  @Post(':id/return')
  @Permissions('LAB_REPORTS_APPROVE')
  returnForCorrection(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.protocols.returnForCorrection(id, dto, user, meta);
  }

  @Post(':id/approve')
  @Permissions('LAB_REPORTS_APPROVE')
  @ApiOperation({ summary: 'Approve: number, QR code and PDF; the sample becomes ready. 403 SAME_PERSON' })
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.protocols.approve(id, user, meta);
  }

  @Post(':id/revoke')
  @Permissions('LAB_REPORTS_APPROVE')
  @ApiOperation({ summary: 'Take an approved protocol back; printed QR codes stop being valid, the number stays' })
  revoke(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.protocols.revoke(id, dto, user, meta);
  }

  @Delete(':id')
  @Permissions('LAB_REPORTS_ENTER')
  @ApiOperation({ summary: 'Delete a draft that never got a number' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.protocols.remove(id, user, meta);
  }
}
