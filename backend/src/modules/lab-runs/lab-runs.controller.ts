import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { BranchRequired } from '../../common/branch-scope/branch.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { sendFile } from '../../common/files/file-response.util';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { ReasonDto } from '../lab-reports/dto/lab-report.dto';
import { CreateRunDto, RunQueryDto, RunSamplesQueryDto, SaveAssayDto, SaveRunDto } from './dto/lab-runs.dto';
import { LabAssaysService } from './lab-assays.service';
import { LabRunsService } from './lab-runs.service';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('Laboratory runs')
@ApiBearerAuth()
@Permissions('LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE')
@BranchRequired()
@Controller('lab-runs')
export class LabRunsController {
  constructor(
    private readonly runs: LabRunsService,
    private readonly assays: LabAssaysService,
  ) {}

  @Get('assays')
  @Permissions('LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE', 'LAB_TESTS_MANAGE')
  @ApiOperation({ summary: 'ELISA / PCR setups of the laboratory with the kit batches in stock' })
  listAssays() {
    return this.assays.findAll();
  }

  @Post('assays')
  @Permissions('LAB_TESTS_MANAGE')
  @ApiOperation({ summary: 'Controls, cut-off and answers as in the kit instruction. 400 ASSAY_RULES, 409 NAME_TAKEN' })
  addAssay(@Body() dto: SaveAssayDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.assays.save(null, dto, user, meta);
  }

  @Put('assays/:id')
  @Permissions('LAB_TESTS_MANAGE')
  @ApiOperation({ summary: 'Completed runs keep the rules they were read with' })
  saveAssay(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveAssayDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.assays.save(id, dto, user, meta);
  }

  @Get('options')
  @Permissions('LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE', 'LAB_TESTS_MANAGE')
  @ApiOperation({ summary: 'Indicators, reagents and working equipment to choose from' })
  options() {
    return this.assays.options();
  }

  @Get('samples')
  @ApiOperation({ summary: 'Samples waiting for an assay, or one sample by barcode' })
  samples(@Query() query: RunSamplesQueryDto) {
    return this.runs.samples(query);
  }

  @Get()
  @ApiOperation({ summary: 'Runs: status (comma separated), assayId, dateFrom/dateTo, search (number, assay, kit batch, barcode)' })
  findAll(@Query() query: RunQueryDto) {
    return this.runs.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.runs.findOne(id);
  }

  @Get(':id/export')
  @ApiProduces(XLSX_MIME)
  @ApiOperation({ summary: 'Run sheet as Excel; audit-logged' })
  async export(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, { ...(await this.runs.exportXlsx(id, user, meta)), mime: XLSX_MIME });
  }

  @Post()
  @Permissions('LAB_REPORTS_ENTER')
  create(@Body() dto: CreateRunDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.runs.create(dto, user, meta);
  }

  @Put(':id')
  @Permissions('LAB_REPORTS_ENTER')
  @ApiOperation({ summary: 'Saves a draft and reads the plate again. 409 RUN_STATUS' })
  save(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveRunDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.runs.save(id, dto, user, meta);
  }

  @Post(':id/complete')
  @Permissions('LAB_REPORTS_ENTER')
  @ApiOperation({ summary: 'Closes the run and hands the answers over to draft results; none when a control failed. 400 RUN_INCOMPLETE' })
  complete(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.runs.complete(id, user, meta);
  }

  @Post(':id/cancel')
  @Permissions('LAB_REPORTS_APPROVE')
  @ApiOperation({ summary: 'Takes the answers back from drafts. 409 RUN_RESULTS_CLOSED when a result was already sent or approved' })
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.runs.cancel(id, dto.reason, user, meta);
  }

  @Delete(':id')
  @Permissions('LAB_REPORTS_ENTER')
  @ApiOperation({ summary: 'Deletes a draft' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.runs.remove(id, user, meta);
  }
}
