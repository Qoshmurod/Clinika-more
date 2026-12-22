import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, Res, StreamableFile, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { sendFile } from '../../common/files/file-response.util';
import { fileOf, UploadedFileMap, uploadInterceptor } from '../../common/files/upload';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { GuaranteeLetterQueryDto, UploadGuaranteeLetterDto } from './dto/guarantee-letter.dto';
import { GuaranteeLettersService } from './guarantee-letters.service';

@ApiTags('Guarantee letters')
@ApiBearerAuth()
@Permissions('GUARANTEE_LETTERS_VIEW', 'GUARANTEE_LETTERS_UPLOAD')
@Controller('guarantee-letters')
export class GuaranteeLettersController {
  constructor(private readonly letters: GuaranteeLettersService) {}

  @Get()
  @ApiOperation({ summary: 'Letters / templates (`kind`), by contract, search; no file bytes' })
  findAll(@Query() query: GuaranteeLetterQueryDto) {
    return this.letters.findAll(query);
  }

  @Get(':id/file')
  @ApiProduces('application/octet-stream')
  async file(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, await this.letters.file(id));
  }

  @Post()
  @Permissions('GUARANTEE_LETTERS_UPLOAD')
  @UseInterceptors(uploadInterceptor([{ name: 'file', maxCount: 1 }]))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload: `file` (pdf, doc, docx, xls, xlsx, jpg, png, webp; ≤ 15 MB) + kind, title?, contractId?, note?' })
  create(@Body() dto: UploadGuaranteeLetterDto, @UploadedFiles() files: UploadedFileMap, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.letters.create(dto, fileOf(files, 'file'), user, meta);
  }

  @Delete(':id')
  @Permissions('GUARANTEE_LETTERS_UPLOAD')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.letters.remove(id, user, meta);
  }
}
