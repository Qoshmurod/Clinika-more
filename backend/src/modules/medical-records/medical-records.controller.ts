import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { HeadOfficeOnly } from '../../common/branch-scope/branch.decorators';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { sendFile } from '../../common/files/file-response.util';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AddendumDto, SaveNoteDto, SaveTemplateDto, TemplateQueryDto } from './dto/medical-record.dto';
import { MedicalNotesService } from './medical-notes.service';
import { NoteTemplatesService } from './note-templates.service';
import { PatientRecordService } from './patient-record.service';

@ApiTags('Medical records')
@ApiBearerAuth()
@Roles(Role.DOCTOR)
@Controller('medical-records')
export class MedicalRecordsController {
  constructor(
    private readonly notes: MedicalNotesService,
    private readonly record: PatientRecordService,
    private readonly templates: NoteTemplatesService,
  ) {}

  @Get('patients/:patientId')
  @Roles(Role.DOCTOR)
  @Permissions('MEDICAL_RECORDS_VIEW', 'MEDICAL_RECORDS_VIEW_ALL')
  @ApiOperation({ summary: "A patient's visits with their notes; visits of other departments come without text. Every call is audited" })
  patient(@Param('patientId', ParseUUIDPipe) patientId: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.record.ofPatient(patientId, user, meta);
  }

  @Get('visits/:visitId/summary')
  @Roles(Role.DOCTOR)
  @Permissions('MEDICAL_RECORDS_VIEW', 'MEDICAL_RECORDS_VIEW_ALL')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Printable summary of a signed note, for those who may read it. Audit EXPORT' })
  async summary(@Param('visitId', ParseUUIDPipe) visitId: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, await this.record.summary(visitId, user, meta));
  }

  @Get('templates')
  @Roles(Role.DOCTOR)
  @Permissions('MEDICAL_TEMPLATES_MANAGE')
  @ApiOperation({ summary: 'Note templates: a doctor gets the shared ones and those of their departments, a manager all of them' })
  findTemplates(@Query() query: TemplateQueryDto, @CurrentUser() user: AuthUser) {
    return this.templates.findAll(user, query.forNote ?? false);
  }

  @HeadOfficeOnly()
  @Post('templates')
  @Permissions('MEDICAL_TEMPLATES_MANAGE')
  createTemplate(@Body() dto: SaveTemplateDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.templates.save(null, dto, user, meta);
  }

  @HeadOfficeOnly()
  @Put('templates/:id')
  @Permissions('MEDICAL_TEMPLATES_MANAGE')
  updateTemplate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveTemplateDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.templates.save(id, dto, user, meta);
  }

  @HeadOfficeOnly()
  @Delete('templates/:id')
  @Permissions('MEDICAL_TEMPLATES_MANAGE')
  removeTemplate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.templates.remove(id, user, meta);
  }

  @Get('drafts')
  @ApiOperation({ summary: "The doctor's own notes that are not signed yet" })
  drafts(@CurrentUser() user: AuthUser) {
    return this.notes.drafts(user);
  }

  @Get('tickets/:ticketId/note')
  @ApiOperation({ summary: "Note of the doctor's own visit; null when nothing is written yet" })
  note(@Param('ticketId', ParseUUIDPipe) ticketId: string, @CurrentUser() user: AuthUser) {
    return this.notes.ofTicket(ticketId, user);
  }

  @Put('tickets/:ticketId/note')
  @ApiOperation({ summary: 'Save the draft (409 NOTE_CHANGED when saved elsewhere meanwhile, NOTE_SIGNED after signing)' })
  save(@Param('ticketId', ParseUUIDPipe) ticketId: string, @Body() dto: SaveNoteDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.notes.save(ticketId, dto, false, user, meta);
  }

  @Post('tickets/:ticketId/note/sign')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Save and sign. A signed note can no longer be changed, only completed with an addendum' })
  sign(@Param('ticketId', ParseUUIDPipe) ticketId: string, @Body() dto: SaveNoteDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.notes.save(ticketId, dto, true, user, meta);
  }

  @Post('notes/:id/addenda')
  @ApiOperation({ summary: 'Add to a signed note: its author or the doctor of the visit' })
  addendum(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddendumDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.notes.addAddendum(id, dto.text, user, meta);
  }
}
