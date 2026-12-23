import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { BranchRequired, HeadOfficeOnly } from '../../common/branch-scope/branch.decorators';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { DateRangeQueryDto } from '../../common/dto/date-range-query.dto';
import { sendFile } from '../../common/files/file-response.util';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { ReasonDto } from '../lab-reports/dto/lab-report.dto';
import { AcknowledgeDto, CriticalQueryDto, FindingQueryDto, InformedDto, NotificationDto, SaveJournalDto, StatisticsQueryDto } from './dto/lab-registers.dto';
import { LabCriticalService } from './lab-critical.service';
import { LabFindingsService } from './lab-findings.service';
import { LabJournalsService } from './lab-journals.service';
import { LabStatisticsService } from './lab-statistics.service';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('Critical laboratory results')
@ApiBearerAuth()
@Roles(Role.DOCTOR)
@Permissions('LAB_CRITICAL_ACKNOWLEDGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE')
@Controller('lab-critical-alerts')
export class LabCriticalController {
  constructor(private readonly critical: LabCriticalService) {}

  @Get()
  @ApiOperation({ summary: 'Critical results, last changed first: state, dateFrom/dateTo (raised), search. A doctor sees those of their own queue' })
  findAll(@Query() query: CriticalQueryDto, @CurrentUser() user: AuthUser) {
    return this.critical.findAll(query, user);
  }

  @Get('open-count')
  @ApiOperation({ summary: 'How many are not acknowledged yet' })
  openCount(@CurrentUser() user: AuthUser) {
    return this.critical.openCount(user);
  }

  @Get('export')
  @ApiProduces(XLSX_MIME)
  @ApiOperation({ summary: 'The same list as Excel; audit-logged. 400 PERIOD_TOO_LONG' })
  async export(@Query() query: CriticalQueryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, { ...(await this.critical.exportXlsx(query, user, meta)), mime: XLSX_MIME });
  }

  @Post(':id/informed')
  @ApiOperation({ summary: 'Record who was told, how and when' })
  inform(@Param('id', ParseUUIDPipe) id: string, @Body() dto: InformedDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.critical.inform(id, dto, user, meta);
  }

  @Post(':id/acknowledge')
  @Roles(Role.DOCTOR)
  @Permissions('LAB_CRITICAL_ACKNOWLEDGE')
  @ApiOperation({ summary: 'A responsible person takes it over. 403 SAME_PERSON, 409 CRITICAL_WITHDRAWN' })
  acknowledge(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AcknowledgeDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.critical.acknowledge(id, dto, user, meta);
  }
}

@ApiTags('Laboratory findings')
@ApiBearerAuth()
@Permissions('LAB_FINDINGS_MANAGE')
@Controller('lab-findings')
export class LabFindingsController {
  constructor(private readonly findings: LabFindingsService) {}

  @Get()
  @ApiOperation({ summary: 'Positive results and site samples that do not meet the requirement: state, dateFrom/dateTo (found), search' })
  findAll(@Query() query: FindingQueryDto) {
    return this.findings.findAll(query);
  }

  @Get('export')
  @ApiProduces(XLSX_MIME)
  @ApiOperation({ summary: 'The same list as Excel; audit-logged. 400 PERIOD_TOO_LONG' })
  async export(@Query() query: FindingQueryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, { ...(await this.findings.exportXlsx(query, user, meta)), mime: XLSX_MIME });
  }

  @Post(':id/notifications')
  @ApiOperation({ summary: 'Record who was told, how and when' })
  addNotification(@Param('id', ParseUUIDPipe) id: string, @Body() dto: NotificationDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.findings.addNotification(id, dto, user, meta);
  }

  @Delete(':id/notifications/:notificationId')
  removeNotification(@Param('id', ParseUUIDPipe) id: string, @Param('notificationId', ParseUUIDPipe) notificationId: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.findings.removeNotification(id, notificationId, user, meta);
  }

  @Put(':id/not-required')
  @ApiOperation({ summary: 'Nobody has to be told, with the reason. 409 FINDING_WITHDRAWN' })
  setNotRequired(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.findings.setNotRequired(id, dto.reason, user, meta);
  }

  @Delete(':id/not-required')
  clearNotRequired(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.findings.setNotRequired(id, null, user, meta);
  }
}

@ApiTags('Laboratory journals')
@ApiBearerAuth()
@Permissions('LAB_JOURNALS_VIEW')
@Controller('lab-journals')
export class LabJournalsController {
  constructor(
    private readonly journals: LabJournalsService,
    private readonly statistics: LabStatisticsService,
  ) {}

  @Get()
  findAll() {
    return this.journals.findAll();
  }

  @HeadOfficeOnly()
  @Post()
  @Permissions('LAB_TESTS_MANAGE')
  @ApiOperation({ summary: 'Journal layout: samples and columns with headings. 409 NAME_TAKEN' })
  create(@Body() dto: SaveJournalDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.journals.save(null, dto, user, meta);
  }

  @Get('statistics')
  @ApiOperation({ summary: 'Approved results of a year by month: indicators, microorganisms, site samples' })
  report(@Query() query: StatisticsQueryDto) {
    return this.statistics.report(query.year);
  }

  @Get('statistics/export')
  @ApiProduces(XLSX_MIME)
  async reportExport(@Query() query: StatisticsQueryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, { ...(await this.statistics.exportXlsx(query.year, user, meta)), mime: XLSX_MIME });
  }

  @HeadOfficeOnly()
  @Put(':id')
  @Permissions('LAB_TESTS_MANAGE')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveJournalDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.journals.save(id, dto, user, meta);
  }

  @BranchRequired()
  @Get(':id/rows')
  @ApiOperation({ summary: 'Samples received in the period (default: this month), cells in column order' })
  rows(@Param('id', ParseUUIDPipe) id: string, @Query() query: DateRangeQueryDto) {
    return this.journals.rows(id, query);
  }

  @BranchRequired()
  @Get(':id/export')
  @ApiProduces(XLSX_MIME)
  @ApiOperation({ summary: 'The journal as Excel; audit-logged. 400 PERIOD_TOO_LONG' })
  async export(@Param('id', ParseUUIDPipe) id: string, @Query() query: DateRangeQueryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, { ...(await this.journals.exportXlsx(id, query, user, meta)), mime: XLSX_MIME });
  }
}
