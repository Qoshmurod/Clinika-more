import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query, StreamableFile, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { BranchRequired } from '../../common/branch-scope/branch.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { fileOf, UploadedFileMap, uploadInterceptor } from '../../common/files/upload';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AnalyzerReconService } from './analyzer-recon.service';
import { ControlRunsService } from './control-runs.service';
import {
  AnalyzerCountDto,
  BalanceQueryDto,
  MonthlyBalanceQueryDto,
  StageStopClearDto,
  StageStopDto,
  StageStopQueryDto,
  CancelControlRunDto,
  ControlRunDto,
  ControlRunQueryDto,
  CorrectAnalyzerCountDto,
  InventoryDto,
  InventoryQueryDto,
  NormImportApplyDto,
  ReagentNormQueryDto,
  ReagentNormsDto,
  ReconciliationQueryDto,
  ServiceAnalyzersDto,
  StaffUsageQueryDto,
  UsageQueryDto,
  WriteoffDecisionDto,
  WriteoffDto,
  WriteoffQueryDto,
} from './dto/lab-control.dto';
import { NormImportService } from './norm-import.service';
import { ReagentBalanceService } from './reagent-balance.service';
import { ReagentControlService } from './reagent-control.service';
import { StaffUsageService } from './staff-usage.service';
import { StageStopsService } from './stage-stops.service';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('Lab control')
@ApiBearerAuth()
@BranchRequired()
@Controller('lab-control')
export class LabControlController {
  constructor(
    private readonly analyzers: AnalyzerReconService,
    private readonly reagents: ReagentControlService,
    private readonly controlRuns: ControlRunsService,
    private readonly balance: ReagentBalanceService,
    private readonly normImport: NormImportService,
    private readonly staffUsage: StaffUsageService,
    private readonly stageStopsService: StageStopsService,
  ) {}

  // ---------- analyzers ----------

  @Get('analyzers')
  @Permissions('ANALYZER_COUNTS_ENTER', 'CONTROL_REPORTS_VIEW', 'EQUIPMENT_MANAGE')
  @ApiOperation({ summary: 'Active devices with the services they run and their last counter entry' })
  analyzerList() {
    return this.analyzers.analyzers();
  }

  @Put('analyzers/:equipmentId/services')
  @Permissions('EQUIPMENT_MANAGE')
  @ApiOperation({ summary: 'Replace the services run on this analyzer (runs per test)' })
  setServices(@Param('equipmentId', ParseUUIDPipe) id: string, @Body() dto: ServiceAnalyzersDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.analyzers.setServices(id, dto, user, meta);
  }

  @Get('analyzers/:equipmentId/counts')
  @Permissions('ANALYZER_COUNTS_ENTER', 'CONTROL_REPORTS_VIEW')
  counts(@Param('equipmentId', ParseUUIDPipe) id: string, @Query() query: ReconciliationQueryDto) {
    return this.analyzers.counts(id, query);
  }

  @Post('analyzers/:equipmentId/counts')
  @Permissions('ANALYZER_COUNTS_ENTER')
  @ApiOperation({ summary: 'End-of-day counter; returns the day’s reconciliation. 409 COUNT_EXISTS, 400 START_REQUIRED' })
  addCount(@Param('equipmentId', ParseUUIDPipe) id: string, @Body() dto: AnalyzerCountDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.analyzers.addCount(id, dto, user, meta);
  }

  @Patch('analyzer-counts/:id')
  @Permissions('ANALYZER_COUNTS_ENTER', 'CONTROL_REPORTS_VIEW')
  @ApiOperation({ summary: 'Correct an entry (reason required; alerts the security chat)' })
  correctCount(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CorrectAnalyzerCountDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.analyzers.correctCount(id, dto, user, meta);
  }

  @Get('analyzers/reconciliation')
  @Permissions('CONTROL_REPORTS_VIEW')
  @ApiOperation({ summary: 'Per analyzer and day: counter runs vs registered tests (default: this month)' })
  reconciliation(@Query() query: ReconciliationQueryDto) {
    return this.analyzers.reconciliation(query);
  }

  // ---------- reagent norms ----------

  @Get('norms')
  @Permissions('REAGENT_NORMS_MANAGE', 'CONTROL_REPORTS_VIEW', 'REAGENTS_VIEW')
  norms(@Query() query: ReagentNormQueryDto) {
    return this.reagents.norms(query);
  }

  @Post('norms/import/preview')
  @HttpCode(HttpStatus.OK)
  @Permissions('REAGENT_NORMS_MANAGE')
  @UseInterceptors(uploadInterceptor([{ name: 'file', maxCount: 1 }]))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Read norms from a lab workbook (xlsx / xls, every sheet) and suggest services and reagents; changes nothing' })
  importPreview(@UploadedFiles() files: UploadedFileMap) {
    return this.normImport.preview(fileOf(files, 'file'));
  }

  @Post('norms/import/apply')
  @HttpCode(HttpStatus.OK)
  @Permissions('REAGENT_NORMS_MANAGE')
  @ApiOperation({ summary: 'Write the norms a person confirmed from the preview, all services in one transaction (audit-logged, NORM_CHANGED alert)' })
  importApply(@Body() dto: NormImportApplyDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.normImport.apply(dto, user, meta);
  }

  @Put('norms/by-service/:serviceId')
  @Permissions('REAGENT_NORMS_MANAGE')
  @ApiOperation({ summary: 'Replace the reagents one test of this service uses (deducted daily from the next day)' })
  setNorms(@Param('serviceId', ParseUUIDPipe) id: string, @Body() dto: ReagentNormsDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reagents.setNorms(id, dto, user, meta);
  }

  @Post('norms/run')
  @Permissions('REAGENT_NORMS_MANAGE')
  @ApiOperation({ summary: 'Deduct finished days now (also runs hourly)' })
  runNorms() {
    return this.reagents.runDeduction();
  }

  @Get('reagents/usage')
  @Permissions('CONTROL_REPORTS_VIEW')
  @ApiOperation({ summary: 'Per reagent: received, used (norm / by hand), written off, count differences, expected (default: this month)' })
  usage(@Query() query: UsageQueryDto) {
    return this.reagents.usage(query);
  }

  @Get('reagents/balance')
  @Permissions('CONTROL_REPORTS_VIEW')
  @ApiOperation({ summary: 'Yearly kirim–chiqim–qoldiq per reagent with 12 monthly columns (default: this year)' })
  balanceReport(@Query() query: BalanceQueryDto) {
    return this.balance.report(query);
  }

  @Get('reagents/balance/export')
  @Permissions('CONTROL_REPORTS_VIEW')
  @ApiProduces(XLSX_MIME)
  @ApiOperation({ summary: 'The yearly balance as Excel (ombor-qoldiq-YYYY.xlsx); audit-logged' })
  async balanceExport(@Query() query: BalanceQueryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta): Promise<StreamableFile> {
    const file = await this.balance.exportXlsx(query, user, meta);
    return new StreamableFile(file.buffer, { type: XLSX_MIME, disposition: `attachment; filename="${file.filename}"`, length: file.buffer.length });
  }

  @Get('norms/by-service/:serviceId/stages')
  @Permissions('REAGENT_NORMS_MANAGE', 'CONTROL_REPORTS_VIEW', 'CONTROL_RUNS_ENTER')
  @ApiOperation({ summary: 'A service’s analysis stages in order (empty = no stages)' })
  normStages(@Param('serviceId', ParseUUIDPipe) serviceId: string) {
    return this.reagents.stages(serviceId);
  }

  @Get('stage-stops')
  @Permissions('CONTROL_RUNS_ENTER', 'CONTROL_REPORTS_VIEW')
  @ApiOperation({ summary: 'Registered tests of staged analyses on a day, with the stage each result came out at' })
  stageStops(@Query() query: StageStopQueryDto) {
    return this.stageStopsService.list(query);
  }

  @Put('stage-stops/:ticketServiceId')
  @Permissions('CONTROL_RUNS_ENTER')
  @ApiOperation({ summary: 'Mark the last stage done for a test; a deducted day is re-counted at once. Audit-logged.' })
  setStageStop(@Param('ticketServiceId', ParseUUIDPipe) id: string, @Body() dto: StageStopDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.stageStopsService.set(id, dto, user, meta);
  }

  @Post('stage-stops/:ticketServiceId/clear')
  @Permissions('CONTROL_RUNS_ENTER')
  @ApiOperation({ summary: 'Remove a stage mark (the test counts every stage again). Audit-logged.' })
  clearStageStop(@Param('ticketServiceId', ParseUUIDPipe) id: string, @Body() dto: StageStopClearDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.stageStopsService.clear(id, dto, user, meta);
  }

  @Get('reagents/balance/monthly')
  @Permissions('CONTROL_REPORTS_VIEW')
  @ApiOperation({ summary: 'One month: kirim–chiqim–qoldiq with sums, usage per day, use per analysis (default: this month)' })
  monthlyBalance(@Query() query: MonthlyBalanceQueryDto) {
    return this.balance.monthly(query);
  }

  @Get('reagents/balance/monthly/export')
  @Permissions('CONTROL_REPORTS_VIEW')
  @ApiProduces(XLSX_MIME)
  @ApiOperation({ summary: 'The monthly balance as Excel (ombor-oylik-YYYY-MM.xlsx); audit-logged' })
  async monthlyBalanceExport(@Query() query: MonthlyBalanceQueryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta): Promise<StreamableFile> {
    const file = await this.balance.exportMonthlyXlsx(query, user, meta);
    return new StreamableFile(file.buffer, { type: XLSX_MIME, disposition: `attachment; filename="${file.filename}"`, length: file.buffer.length });
  }

  @Get('reagents/staff-usage')
  @Permissions('CONTROL_REPORTS_VIEW')
  @ApiOperation({ summary: 'Analyses and controls per staff member × current norms (like the staff sheets of the lab workbooks)' })
  staffUsageReport(@Query() query: StaffUsageQueryDto) {
    return this.staffUsage.report(query);
  }

  @Get('reagents/staff-usage/export')
  @Permissions('CONTROL_REPORTS_VIEW')
  @ApiProduces(XLSX_MIME)
  @ApiOperation({ summary: 'The staff usage report as Excel, one sheet per person; audit-logged' })
  async staffUsageExport(@Query() query: StaffUsageQueryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta): Promise<StreamableFile> {
    const file = await this.staffUsage.exportXlsx(query, user, meta);
    return new StreamableFile(file.buffer, { type: XLSX_MIME, disposition: `attachment; filename="${file.filename}"`, length: file.buffer.length });
  }

  // ---------- control runs (nazorat) ----------

  @Get('control-runs')
  @Permissions('CONTROL_RUNS_ENTER', 'CONTROL_REPORTS_VIEW')
  controlRunList(@Query() query: ControlRunQueryDto) {
    return this.controlRuns.list(query);
  }

  @Post('control-runs')
  @Permissions('CONTROL_RUNS_ENTER')
  @ApiOperation({ summary: 'Control runs of a service on a day; deducted with its norms. A past, already deducted day is deducted at once and alerts the security chat' })
  createControlRun(@Body() dto: ControlRunDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.controlRuns.create(dto, user, meta);
  }

  @Post('control-runs/:id/cancel')
  @Permissions('CONTROL_RUNS_ENTER')
  @ApiOperation({ summary: 'Cancel an entry before its day is deducted (author only). 409 ALREADY_DEDUCTED' })
  cancelControlRun(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelControlRunDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.controlRuns.cancel(id, dto, user, meta);
  }

  // ---------- inventory ----------

  @Get('inventories')
  @Permissions('INVENTORY_COUNT', 'CONTROL_REPORTS_VIEW')
  inventories(@Query() query: InventoryQueryDto) {
    return this.reagents.inventories(query);
  }

  @Get('inventories/:id')
  @Permissions('INVENTORY_COUNT', 'CONTROL_REPORTS_VIEW')
  inventory(@Param('id', ParseUUIDPipe) id: string) {
    return this.reagents.inventory(id);
  }

  @Post('inventories')
  @Permissions('INVENTORY_COUNT')
  @ApiOperation({ summary: 'First person: counted amounts (stock does not change yet)' })
  createInventory(@Body() dto: InventoryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reagents.createInventory(dto, user, meta);
  }

  @Put('inventories/:id')
  @Permissions('INVENTORY_COUNT')
  updateInventory(@Param('id', ParseUUIDPipe) id: string, @Body() dto: InventoryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reagents.updateInventory(id, dto, user, meta);
  }

  @Post('inventories/:id/confirm')
  @Permissions('INVENTORY_COUNT')
  @ApiOperation({ summary: 'Second person confirms: differences become stock corrections. 403 SAME_PERSON' })
  confirmInventory(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reagents.confirmInventory(id, user, meta);
  }

  @Post('inventories/:id/cancel')
  @Permissions('INVENTORY_COUNT')
  cancelInventory(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reagents.cancelInventory(id, user, meta);
  }

  // ---------- write-offs ----------

  @Get('writeoffs')
  @Permissions('REAGENTS_STOCK', 'REAGENT_WRITEOFF_APPROVE', 'CONTROL_REPORTS_VIEW')
  writeoffs(@Query() query: WriteoffQueryDto) {
    return this.reagents.writeoffs(query);
  }

  @Post('writeoffs')
  @Permissions('REAGENTS_STOCK', 'REAGENTS_MANAGE')
  @ApiOperation({ summary: 'Request a write-off (expired, damaged…); the stock changes on approval' })
  requestWriteoff(@Body() dto: WriteoffDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reagents.requestWriteoff(dto, user, meta);
  }

  @Post('writeoffs/:id/approve')
  @Permissions('REAGENT_WRITEOFF_APPROVE')
  @ApiOperation({ summary: 'A second person approves: OUT movement + security alert. 403 SAME_PERSON' })
  approveWriteoff(@Param('id', ParseUUIDPipe) id: string, @Body() dto: WriteoffDecisionDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reagents.approveWriteoff(id, dto, user, meta);
  }

  @Post('writeoffs/:id/reject')
  @Permissions('REAGENT_WRITEOFF_APPROVE')
  rejectWriteoff(@Param('id', ParseUUIDPipe) id: string, @Body() dto: WriteoffDecisionDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reagents.rejectWriteoff(id, dto, user, meta);
  }
}
