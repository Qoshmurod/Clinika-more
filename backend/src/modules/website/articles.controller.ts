import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  Res,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor, FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { HeadOfficeOnly } from '../../common/branch-scope/branch.decorators';
import { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { ArticlesService } from './articles.service';
import { IMAGE_LIMITS } from './domain/article-images';
import { VIDEO_LIMITS } from './domain/video-limits';
import {
  AddImageDto,
  ArticleQueryDto,
  CreateArticleDto,
  StartVideoDto,
  UpdateArticleDto,
  UpdateImagesDto,
  UpdateSiteContentDto,
  UpdateWebsiteSettingsDto,
} from './dto/article.dto';
import { SiteContentService } from './site-content.service';

/** Staff side of the website: news / articles and the home page texts. */
@ApiTags('Website (staff)')
@ApiBearerAuth()
@Permissions('WEBSITE_MANAGE')
@HeadOfficeOnly()
@Controller('website-admin')
export class ArticlesController {
  constructor(
    private readonly articles: ArticlesService,
    private readonly content: SiteContentService,
  ) {}

  @Get('articles')
  @ApiOperation({ summary: 'All articles (drafts too); no cover bytes' })
  findAll(@Query() query: ArticleQueryDto) {
    return this.articles.findAll(query);
  }

  @Get('articles/:id')
  @ApiOperation({ summary: 'One article with its cover data URL' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.articles.findOne(id);
  }

  @Post('articles')
  create(@Body() dto: CreateArticleDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.articles.create(dto, user.id, meta);
  }

  @Patch('articles/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateArticleDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.articles.update(id, dto, user.id, meta);
  }

  @Delete('articles/:id')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.articles.remove(id, user.id, meta);
  }

  @Get('content')
  @ApiOperation({ summary: 'Home page texts in every language' })
  getContent() {
    return this.content.get();
  }

  @Put('content')
  updateContent(@Body() dto: UpdateSiteContentDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.content.update(dto, user.id, meta);
  }

  // ───────────── video ─────────────

  @Post('articles/:id/video')
  @ApiOperation({ summary: 'Start a chunked video upload (MP4/MOV, ≤ 10 min, ≤ 500 MB); returns uploadId and chunk size' })
  startVideo(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StartVideoDto) {
    return this.articles.startVideo(id, dto.size);
  }

  @Put('articles/:id/video/:uploadId')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Append one chunk (field "chunk", ≤ 8 MB) at ?offset=' })
  @UseInterceptors(FileInterceptor('chunk', { limits: { fileSize: VIDEO_LIMITS.CHUNK_BYTES, files: 1 } }))
  appendVideo(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('uploadId', ParseUUIDPipe) uploadId: string,
    @Query('offset', ParseIntPipe) offset: number,
    @UploadedFile() chunk?: Express.Multer.File,
  ) {
    if (!chunk) throw new BadRequestException('chunk is required');
    return this.articles.appendVideoChunk(id, uploadId, offset, chunk.buffer);
  }

  @Post('articles/:id/video/:uploadId/finish')
  @ApiOperation({ summary: 'Check the uploaded file (MP4/MOV, duration ≤ 10 min) and attach it to the article' })
  finishVideo(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('uploadId', ParseUUIDPipe) uploadId: string,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.articles.finishVideo(id, uploadId, user.id, meta);
  }

  @Delete('articles/:id/video')
  removeVideo(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.articles.removeVideo(id, user.id, meta);
  }

  // ───────────── gallery ─────────────

  @Post('articles/:id/images')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Add a picture to the gallery: "file" (≤ 2048 px) and "thumb" (≤ 640 px), JPEG/PNG/WebP; width, height, caption' })
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'file', maxCount: 1 },
        { name: 'thumb', maxCount: 1 },
      ],
      { limits: { fileSize: IMAGE_LIMITS.MAX_BYTES, files: 2 } },
    ),
  )
  addImage(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFiles() files: { file?: Express.Multer.File[]; thumb?: Express.Multer.File[] },
    @Body() dto: AddImageDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    const full = files?.file?.[0];
    const thumb = files?.thumb?.[0];
    if (!full || !thumb) throw new BadRequestException('file and thumb are required');
    return this.articles.addImage(id, full.buffer, thumb.buffer, dto, user.id, meta);
  }

  @Put('articles/:id/images')
  @ApiOperation({ summary: 'Gallery order (first = picture 1, "[rasm 1]" in the text) and captions' })
  updateImages(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateImagesDto) {
    return this.articles.updateImages(id, dto);
  }

  @Get('articles/:id/images/:imageId/thumb')
  @ApiProduces('image/*')
  @ApiOperation({ summary: 'Preview of a gallery picture for the staff app (drafts too)' })
  async imageThumb(@Param('id', ParseUUIDPipe) id: string, @Param('imageId', ParseUUIDPipe) imageId: string, @Res() res: Response): Promise<void> {
    const { path, type } = await this.articles.publishedImage(id, imageId, true, false);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(path, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400' } });
  }

  @Delete('articles/:id/images/:imageId')
  removeImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.articles.removeImage(id, imageId, user.id, meta);
  }

  // ───────────── settings (WEBSITE_SETTINGS; status readable with either website permission) ─────────────

  @Get('settings')
  @Permissions('WEBSITE_MANAGE', 'WEBSITE_SETTINGS')
  @ApiOperation({ summary: 'Website on/off, its address and when it last requested data' })
  getSettings() {
    return this.content.settingsView();
  }

  @Put('settings')
  @Permissions('WEBSITE_SETTINGS')
  updateSettings(@Body() dto: UpdateWebsiteSettingsDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.content.updateSettings(dto, user.id, meta);
  }
}
