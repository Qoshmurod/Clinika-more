import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { sendFile } from '../../common/files/file-response.util';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { ChangeSampleStatusDto, CreateLabSampleDto, LabSampleQueryDto, LabSampleSummaryQueryDto, SampleLabelsQueryDto } from './dto/lab-sample.dto';
import { LabSamplesService } from './lab-samples.service';
import { SampleLabelService } from './sample-label.service';

@ApiTags('Lab samples')
@ApiBearerAuth()
@Roles(Role.DOCTOR)
@Permissions('SAMPLES_VIEW', 'SAMPLES_MANAGE', 'LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE')
@Controller('lab-samples')
export class LabSamplesController {
  constructor(
    private readonly samples: LabSamplesService,
    private readonly labels: SampleLabelService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List: status (comma separated), dateFrom/dateTo (received day), patientId, queueTicketId, search (barcode, patient, type)' })
  findAll(@Query() query: LabSampleQueryDto, @CurrentUser() user: AuthUser) {
    return this.samples.findAll(query, user);
  }

  @Get('summary')
  @ApiOperation({ summary: 'Counts by status, turnaround (avg / median / max minutes) and open samples' })
  summary(@Query() query: LabSampleSummaryQueryDto, @CurrentUser() user: AuthUser) {
    return this.samples.summary(query, user);
  }

  @Get('labels')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Label PDF, one label per page: ?ids=a,b&size=58x40|40x30' })
  async printLabels(@Query() query: SampleLabelsQueryDto, @CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const samples = await this.samples.forLabels(query.ids, user);
    const data = await this.labels.render(samples, query.size);
    return sendFile(res, { name: `yorliq-${samples[0].barcode}.pdf`, mime: 'application/pdf', data });
  }

  @Get('barcode/:barcode')
  @ApiOperation({ summary: 'Scanner lookup by the printed barcode' })
  byBarcode(@Param('barcode') barcode: string, @CurrentUser() user: AuthUser) {
    return this.samples.findByBarcode(barcode, user);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.samples.findOne(id, user);
  }

  @Post()
  @Roles(Role.DOCTOR)
  @Permissions('SAMPLES_MANAGE')
  @ApiOperation({ summary: 'Register 1..10 samples (each gets a barcode). A doctor only for a visit of their own queue' })
  create(@Body() dto: CreateLabSampleDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.samples.create(dto, user, meta);
  }

  @Patch(':id/status')
  @Roles(Role.DOCTOR)
  @Permissions('SAMPLES_MANAGE')
  @ApiOperation({ summary: 'Move: RECEIVED → IN_ANALYSIS → READY, or REJECTED (reason). Going back needs SAMPLES_MANAGE. 409 SAMPLE_STATUS' })
  changeStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeSampleStatusDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.samples.changeStatus(id, dto, user, meta);
  }
}
