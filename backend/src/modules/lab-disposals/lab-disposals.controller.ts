import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { BranchRequired } from '../../common/branch-scope/branch.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { sendFile } from '../../common/files/file-response.util';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { CancelDisposalDto, CreateDisposalDto, DisposalCandidatesQueryDto, DisposalQueryDto } from './dto/lab-disposal.dto';
import { LabDisposalsService } from './lab-disposals.service';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('Lab disposals')
@ApiBearerAuth()
@Permissions('LAB_DISPOSALS_ENTER', 'SAMPLES_VIEW', 'SAMPLES_MANAGE')
@BranchRequired()
@Controller('lab-disposals')
export class LabDisposalsController {
  constructor(private readonly disposals: LabDisposalsService) {}

  @Get()
  @ApiOperation({ summary: 'Log of samples and cultures made harmless: state, dateFrom/dateTo, search (barcode, name, method)' })
  list(@Query() query: DisposalQueryDto) {
    return this.disposals.list(query);
  }

  @Get('candidates')
  @Permissions('LAB_DISPOSALS_ENTER')
  @ApiOperation({ summary: 'Ready and rejected samples that are not in the log yet, oldest first (at most 300)' })
  candidates(@Query() query: DisposalCandidatesQueryDto) {
    return this.disposals.candidates(query);
  }

  @Get('options')
  @Permissions('LAB_DISPOSALS_ENTER')
  options() {
    return this.disposals.options();
  }

  @Get('export')
  @ApiProduces(XLSX_MIME)
  @ApiOperation({ summary: 'The same list as Excel; audit-logged. 400 PERIOD_TOO_LONG' })
  async export(@Query() query: DisposalQueryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, { ...(await this.disposals.exportXlsx(query, user, meta)), mime: XLSX_MIME });
  }

  @Post()
  @Permissions('LAB_DISPOSALS_ENTER')
  @ApiOperation({ summary: 'Write down a disposal. 409 SAMPLE_STATUS (analysis not finished), 409 SAMPLE_DISPOSED' })
  create(@Body() dto: CreateDisposalDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.disposals.create(dto, user, meta);
  }

  @Post(':id/confirm')
  @Permissions('LAB_DISPOSALS_ENTER')
  @ApiOperation({ summary: 'Second person. 403 SAME_PERSON' })
  confirm(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.disposals.confirm(id, user, meta);
  }

  @Post(':id/cancel')
  @Permissions('LAB_DISPOSALS_ENTER')
  @ApiOperation({ summary: 'Entered by mistake: the entry stays, its samples are free again' })
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelDisposalDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.disposals.cancel(id, dto.reason, user, meta);
  }
}
