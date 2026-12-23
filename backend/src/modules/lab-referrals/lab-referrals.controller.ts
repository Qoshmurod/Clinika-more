import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { BranchRequired } from '../../common/branch-scope/branch.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { sendFile } from '../../common/files/file-response.util';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { CancelReferralDto, CreateReferralDto, PostponeReferralDto, ReceiveReferralDto, ReferralQueryDto, ReferralSamplesQueryDto } from './dto/lab-referral.dto';
import { LabReferralsService } from './lab-referrals.service';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('Lab referrals')
@ApiBearerAuth()
@Permissions('LAB_REFERRALS_MANAGE')
@BranchRequired()
@Controller('lab-referrals')
export class LabReferralsController {
  constructor(private readonly referrals: LabReferralsService) {}

  @Get()
  @Permissions('LAB_REFERRALS_MANAGE', 'SAMPLES_VIEW', 'SAMPLES_MANAGE')
  @ApiOperation({ summary: 'Samples sent to another laboratory, open ones first by due day: state (also OVERDUE), dateFrom/dateTo (sent), search' })
  list(@Query() query: ReferralQueryDto) {
    return this.referrals.list(query);
  }

  @Get('summary')
  @Permissions('LAB_REFERRALS_MANAGE', 'SAMPLES_VIEW', 'SAMPLES_MANAGE')
  summary() {
    return this.referrals.summary();
  }

  @Get('export')
  @Permissions('LAB_REFERRALS_MANAGE', 'SAMPLES_VIEW', 'SAMPLES_MANAGE')
  @ApiProduces(XLSX_MIME)
  @ApiOperation({ summary: 'The same list as Excel; audit-logged. 400 PERIOD_TOO_LONG' })
  async export(@Query() query: ReferralQueryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, { ...(await this.referrals.exportXlsx(query, user, meta)), mime: XLSX_MIME });
  }

  @Get('samples')
  @ApiOperation({ summary: 'Samples that can be sent, newest first (at most 50)' })
  samples(@Query() query: ReferralSamplesQueryDto) {
    return this.referrals.samples(query);
  }

  @Get('options')
  options() {
    return this.referrals.options();
  }

  @Post()
  @ApiOperation({ summary: 'Send samples, one entry each. 409 SAMPLE_STATUS, SAMPLE_DISPOSED, ALREADY_SENT' })
  create(@Body() dto: CreateReferralDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.referrals.create(dto, user, meta);
  }

  @Post(':id/receive')
  @ApiOperation({ summary: 'The answer came, or a correction of its document. 409 RESULT_APPROVED' })
  receive(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReceiveReferralDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.referrals.receive(id, dto, user, meta);
  }

  @Patch(':id/due')
  postpone(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PostponeReferralDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.referrals.postpone(id, dto.dueOn, user, meta);
  }

  @Post(':id/cancel')
  @ApiOperation({ summary: 'Not sent after all; only before the answer' })
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelReferralDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.referrals.cancel(id, dto.reason, user, meta);
  }
}
