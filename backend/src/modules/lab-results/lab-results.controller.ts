import { Body, Controller, Delete, Get, Param, ParseBoolPipe, ParseUUIDPipe, Post, Query, Res, StreamableFile, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { sendFile } from '../../common/files/file-response.util';
import { fileOf, UploadedFileMap, uploadInterceptor } from '../../common/files/upload';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { LabResultQueryDto, UploadLabResultDto } from './dto/lab-result.dto';
import { LabResultsService } from './lab-results.service';

@ApiTags('Lab results')
@ApiBearerAuth()
@Roles(Role.DOCTOR)
@Permissions('LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE')
@Controller('lab-results')
export class LabResultsController {
  constructor(private readonly results: LabResultsService) {}

  @Get()
  @ApiOperation({ summary: "A patient's results (no file bytes) with Telegram delivery counts, and whether the patient uses the bot" })
  list(@Query() query: LabResultQueryDto, @CurrentUser() user: AuthUser) {
    return this.results.listForPatient(query.patientId, user);
  }

  @Get('pending')
  @Roles(Role.DOCTOR)
  @ApiOperation({ summary: "The doctor's own result-issuing visits of the last 7 days that have no result yet" })
  pending(@CurrentUser() user: AuthUser) {
    return this.results.pending(user);
  }

  @Get('unreleased')
  @Permissions('LAB_REPORTS_APPROVE')
  @ApiOperation({ summary: 'Uploaded files waiting for approval (when uploads need approval), oldest first' })
  unreleased() {
    return this.results.unreleased();
  }

  @Get(':id/file')
  @ApiProduces('application/octet-stream')
  @ApiOperation({ summary: 'The file with its verification QR code; ?original=true (LAB_RESULTS_MANAGE) gives it exactly as uploaded' })
  async file(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('original', new ParseBoolPipe({ optional: true })) original: boolean | undefined,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return sendFile(res, await this.results.file(id, user, original ?? false));
  }

  @Post(':id/release')
  @Permissions('LAB_REPORTS_APPROVE')
  @ApiOperation({ summary: 'Approve an uploaded file: the bot delivers it. 409 RESULT_RELEASED, 403 SAME_PERSON (uploader)' })
  release(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.results.release(id, user, meta);
  }

  @Post()
  @Roles(Role.DOCTOR)
  @Permissions('LAB_RESULTS_MANAGE')
  @UseInterceptors(uploadInterceptor([{ name: 'file', maxCount: 1 }]))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Upload: `file` (pdf, jpg, png, webp; ≤ 15 MB) + patientId, queueTicketId?, title?, note?. A doctor uploads only to a visit of their own queue',
  })
  create(@Body() dto: UploadLabResultDto, @UploadedFiles() files: UploadedFileMap, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.results.create(dto, fileOf(files, 'file'), user, meta);
  }

  @Delete(':id')
  @Roles(Role.DOCTOR)
  @Permissions('LAB_RESULTS_MANAGE')
  @ApiOperation({ summary: 'Delete (LAB_RESULTS_MANAGE or the uploader); the bot takes the sent message back' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.results.remove(id, user, meta);
  }
}
