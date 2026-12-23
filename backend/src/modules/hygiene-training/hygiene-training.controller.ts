import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { HeadOfficeOnly } from '../../common/branch-scope/branch.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { sendFile } from '../../common/files/file-response.util';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { ReasonDto } from '../lab-reports/dto/lab-report.dto';
import { SamplingActsService } from '../sampling-acts/sampling-acts.service';
import { CertificateQueryDto, CreateGroupDto, GroupQueryDto, SaveGroupDto, SaveProgramDto } from './dto/hygiene-training.dto';
import { HygieneGroupsService } from './hygiene-groups.service';
import { HygieneProgramsService } from './hygiene-programs.service';

@ApiTags('Hygiene training')
@ApiBearerAuth()
@Permissions('HYGIENE_TRAINING_MANAGE', 'HYGIENE_TRAINING_APPROVE')
@Controller('hygiene-training')
export class HygieneTrainingController {
  constructor(
    private readonly programs: HygieneProgramsService,
    private readonly groups: HygieneGroupsService,
    private readonly acts: SamplingActsService,
  ) {}

  @Get('programs')
  findPrograms() {
    return this.programs.findAll();
  }

  @HeadOfficeOnly()
  @Post('programs')
  @Permissions('HYGIENE_TRAINING_APPROVE')
  @ApiOperation({ summary: 'Program with the pass mark, validity and certificate wording. 409 NAME_TAKEN' })
  createProgram(@Body() dto: SaveProgramDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.programs.save(null, dto, user, meta);
  }

  @HeadOfficeOnly()
  @Put('programs/:id')
  @Permissions('HYGIENE_TRAINING_APPROVE')
  @ApiOperation({ summary: 'Groups already created keep their pass mark; certificates already issued do not change' })
  updateProgram(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveProgramDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.programs.save(id, dto, user, meta);
  }

  @Get('organizations')
  @ApiOperation({ summary: 'Organizations with a contract valid today' })
  organizations() {
    return this.acts.organizations();
  }

  @Get('certificates')
  @ApiOperation({ summary: 'Issued certificates: state (VALID, EXPIRING within 30 days, EXPIRED, REVOKED), search (number, name, organization)' })
  certificates(@Query() query: CertificateQueryDto) {
    return this.groups.certificates(query);
  }

  @Post('certificates/:participantId/revoke')
  @Permissions('HYGIENE_TRAINING_APPROVE')
  revokeCertificate(@Param('participantId', ParseUUIDPipe) id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.groups.revokeCertificate(id, dto, user, meta);
  }

  @Get('groups')
  @ApiOperation({ summary: 'List: status (comma separated), dateFrom/dateTo (first day), search (number, program, organization, participant)' })
  findAll(@Query() query: GroupQueryDto) {
    return this.groups.findAll(query);
  }

  @Get('groups/:id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.groups.findOne(id);
  }

  @Get('groups/:id/certificates')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Certificates of the group that are not revoked, one page each' })
  async groupPdf(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, await this.groups.file(id));
  }

  @Get('groups/:id/certificates/:participantId')
  @ApiProduces('application/pdf')
  async onePdf(@Param('id', ParseUUIDPipe) id: string, @Param('participantId', ParseUUIDPipe) participantId: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, await this.groups.file(id, participantId));
  }

  @Post('groups')
  @Permissions('HYGIENE_TRAINING_MANAGE')
  create(@Body() dto: CreateGroupDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.groups.create(dto, user, meta);
  }

  @Put('groups/:id')
  @Permissions('HYGIENE_TRAINING_MANAGE')
  @ApiOperation({ summary: 'Save details and participants (DRAFT only). 400 TRAINING_SCORE' })
  save(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveGroupDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.groups.save(id, dto, user, meta);
  }

  @Post('groups/:id/submit')
  @Permissions('HYGIENE_TRAINING_MANAGE')
  @ApiOperation({ summary: 'Send for approval. 400 TRAINING_INCOMPLETE, TRAINING_NOT_FINISHED' })
  submit(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.groups.submit(id, user, meta);
  }

  @Post('groups/:id/return')
  @Permissions('HYGIENE_TRAINING_APPROVE')
  returnForCorrection(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.groups.returnForCorrection(id, dto, user, meta);
  }

  @Post('groups/:id/approve')
  @Permissions('HYGIENE_TRAINING_APPROVE')
  @ApiOperation({ summary: 'Issue certificates to those who passed. 403 SAME_PERSON, 409 CERTIFICATE_FORM_MISSING' })
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.groups.approve(id, user, meta);
  }

  @Delete('groups/:id')
  @Permissions('HYGIENE_TRAINING_MANAGE')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.groups.remove(id, user, meta);
  }
}
