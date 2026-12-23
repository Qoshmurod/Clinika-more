import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { sendFile } from '../../common/files/file-response.util';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { CreateLabReportDto, LabReportQueryDto, ReasonDto, SaveLabReportDto, SubmitLabReportDto } from './dto/lab-report.dto';
import { LabReportsService } from './lab-reports.service';
import { LabWorkloadService } from './lab-workload.service';
import { LabSampleSummaryQueryDto } from '../lab-samples/dto/lab-sample.dto';

@ApiTags('Lab reports (structured results)')
@ApiBearerAuth()
@Roles(Role.DOCTOR)
@Permissions('LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE', 'LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE')
@Controller('lab-reports')
export class LabReportsController {
  constructor(
    private readonly reports: LabReportsService,
    private readonly workload: LabWorkloadService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List: status (DRAFT, SUBMITTED, APPROVED; comma separated), patientId, dateFrom/dateTo (created), search' })
  findAll(@Query() query: LabReportQueryDto, @CurrentUser() user: AuthUser) {
    return this.reports.findAll(query, user);
  }

  @Get('workload')
  @Roles()
  @Permissions('LAB_REPORTS_APPROVE', 'SAMPLES_MANAGE', 'REPORTS_DAILY', 'REPORTS_MONTHLY')
  @ApiOperation({ summary: 'Staff workload: per person samples, results, approvals, tests per day, turnaround (default: this month)' })
  workloadReport(@Query() query: LabSampleSummaryQueryDto) {
    return this.workload.report(query.dateFrom, query.dateTo);
  }

  @Get('dynamics/:patientId')
  @ApiOperation({ summary: "Every approved value of the patient per indicator, oldest first (the patient card's chart)" })
  dynamics(@Param('patientId', ParseUUIDPipe) patientId: string, @CurrentUser() user: AuthUser) {
    return this.reports.dynamics(patientId, user);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.reports.findOne(id, user);
  }

  @Get(':id/pdf')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'PDF: the approved file, or a "not approved" preview' })
  async pdf(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, await this.reports.previewPdf(id, user));
  }

  @Get(':id/preliminaries/:preliminaryId/pdf')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'A preliminary result as issued. 409 RESULT_UNPAID' })
  async preliminaryPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('preliminaryId', ParseUUIDPipe) preliminaryId: string,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return sendFile(res, await this.reports.preliminaryPdf(id, preliminaryId, user));
  }

  @Post()
  @Roles(Role.DOCTOR)
  @Permissions('LAB_REPORTS_ENTER')
  @ApiOperation({ summary: "Start a result: with a visit and no testIds the visit's services' indicators are listed" })
  create(@Body() dto: CreateLabReportDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reports.create(dto, user, meta);
  }

  @Put(':id')
  @Roles(Role.DOCTOR)
  @Permissions('LAB_REPORTS_ENTER')
  @ApiOperation({ summary: 'Save title, conclusion and values (DRAFT only). Flags are computed from the reference ranges. 400 REPORT_VALUE' })
  save(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveLabReportDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reports.save(id, dto, user, meta);
  }

  @Post(':id/submit')
  @Roles(Role.DOCTOR)
  @Permissions('LAB_REPORTS_ENTER')
  @ApiOperation({ summary: 'Send to the lab head, as final (empty rows are dropped) or preliminary. 400 REPORT_EMPTY, SENSITIVITY_INCOMPLETE' })
  submit(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SubmitLabReportDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reports.submit(id, dto, user, meta);
  }

  @Post(':id/return')
  @Roles()
  @Permissions('LAB_REPORTS_APPROVE')
  @ApiOperation({ summary: 'Lab head: back to the laborant with a reason' })
  returnForCorrection(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reports.returnForCorrection(id, dto, user, meta);
  }

  @Post(':id/approve')
  @Roles()
  @Permissions('LAB_REPORTS_APPROVE')
  @ApiOperation({ summary: 'Lab head: approve → PDF with QR, the patient bot delivers it. A preliminary result is stored for the staff only and the report is a draft again. 403 SAME_PERSON' })
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reports.approve(id, user, meta);
  }

  @Post(':id/revoke')
  @Roles()
  @Permissions('LAB_REPORTS_APPROVE')
  @ApiOperation({ summary: 'Lab head: take an approved result back (the file is withdrawn from the patient) and reopen it' })
  revoke(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reports.revoke(id, dto, user, meta);
  }

  @Delete(':id')
  @Roles(Role.DOCTOR)
  @Permissions('LAB_REPORTS_ENTER')
  @ApiOperation({ summary: 'Delete a draft. 409 PRELIMINARY_ISSUED' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reports.remove(id, user, meta);
  }
}
