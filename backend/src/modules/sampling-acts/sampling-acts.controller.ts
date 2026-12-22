import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { sendFile } from '../../common/files/file-response.util';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { CreateSamplingActDto, SamplingActQueryDto } from './dto/sampling-act.dto';
import { SamplingActPdfService } from './sampling-act-pdf.service';
import { SamplingActsService } from './sampling-acts.service';

@ApiTags('Sampling acts')
@ApiBearerAuth()
@Permissions('SAMPLES_VIEW', 'SAMPLES_MANAGE', 'LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE')
@Controller('sampling-acts')
export class SamplingActsController {
  constructor(
    private readonly acts: SamplingActsService,
    private readonly pdf: SamplingActPdfService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List: dateFrom/dateTo (delivery day), contractId, search (act number, organization, site)' })
  findAll(@Query() query: SamplingActQueryDto) {
    return this.acts.findAll(query);
  }

  @Get('organizations')
  @Permissions('SAMPLES_MANAGE')
  @ApiOperation({ summary: 'Organizations with a contract valid today (name and contract number only)' })
  organizations() {
    return this.acts.organizations();
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.acts.findOne(id);
  }

  @Get(':id/pdf')
  @ApiProduces('application/pdf')
  async printAct(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const act = await this.acts.findOne(id);
    return sendFile(res, { name: `dalolatnoma-${act.actNumber.replace('/', '-')}.pdf`, mime: 'application/pdf', data: await this.pdf.render(act) });
  }

  @Post()
  @Permissions('SAMPLES_MANAGE')
  @ApiOperation({ summary: 'Register an act with 1..50 samples; each sample gets a barcode' })
  create(@Body() dto: CreateSamplingActDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.acts.create(dto, user, meta);
  }
}
