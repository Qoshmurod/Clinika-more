import { Controller, Get, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiQuery, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { IsIn, IsOptional } from 'class-validator';
import { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { ArticlesService } from './articles.service';
import { WEBSITE_LOCALES, WebsiteLocale } from './domain/website-locales';
import { PublicArticleQueryDto } from './dto/article.dto';
import { SiteContentService } from './site-content.service';

class LocaleQueryDto {
  @IsOptional() @IsIn(WEBSITE_LOCALES) locale: WebsiteLocale = 'uz';
}

/** Inline image with a day of caching; `nosniff` so the bytes are never treated as a page. */
const sendImage = (res: Response, image: { mime: string; data: Buffer }): StreamableFile => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return new StreamableFile(image.data, { type: image.mime, disposition: 'inline', length: image.data.length });
};

/** A file from the media volume, with a day of caching and Range support (the player seeks without downloading all). */
const sendMedia = (res: Response, path: string, type: string): void => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(path, { headers: { 'Content-Type': type }, maxAge: '1d', acceptRanges: true });
};

/**
 * Read-only endpoints for the public website (no login). They expose only published articles and
 * the clinic's public contact data — never patients, payments or staff.
 */
@ApiTags('Website (public)')
@Public()
@Throttle({ default: { limit: 300, ttl: 60_000 } })
@Controller('website')
export class WebsiteController {
  constructor(
    private readonly articles: ArticlesService,
    private readonly content: SiteContentService,
  ) {}

  @Get('info')
  @ApiQuery({ name: 'locale', enum: WEBSITE_LOCALES, required: false })
  @ApiOperation({ summary: 'Clinic name, contacts, working hours and home page texts' })
  async info(@Query() query: LocaleQueryDto) {
    await this.content.assertPublicEnabled();
    return this.content.info(query.locale);
  }

  @Get('logo')
  @ApiProduces('image/*')
  async logo(@Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    await this.content.assertPublicEnabled();
    const logo = await this.content.logo();
    if (!logo) throw new NotFoundException('Logo not set');
    return sendImage(res, logo);
  }

  @Get('articles')
  @ApiOperation({ summary: 'Published articles of one language, newest first' })
  async findAll(@Query() query: PublicArticleQueryDto) {
    await this.content.assertPublicEnabled();
    return this.articles.findPublished(query);
  }

  @Get('articles/by-slug/:slug')
  async findBySlug(@Param('slug') slug: string) {
    await this.content.assertPublicEnabled();
    return this.articles.findPublishedBySlug(slug);
  }

  // The player makes many Range requests, all through the website server's one IP: no request limit here
  @SkipThrottle()
  @Get('articles/:id/video')
  @ApiProduces('video/mp4')
  @ApiOperation({ summary: 'Video of a published article in the default quality (best up to 1080p); Range requests supported' })
  async video(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    await this.content.assertPublicEnabled();
    sendMedia(res, await this.articles.publishedVideo(id), 'video/mp4');
  }

  // The player makes many Range requests, all through the website server's one IP: no request limit here
  @SkipThrottle()
  @Get('articles/:id/video/:quality')
  @ApiProduces('video/mp4')
  @ApiOperation({ summary: 'One quality (2160, 1440, 1080, 720, 480, 360 — see videoQualities); Range requests supported' })
  async videoQuality(@Param('id', ParseUUIDPipe) id: string, @Param('quality', ParseIntPipe) quality: number, @Res() res: Response): Promise<void> {
    await this.content.assertPublicEnabled();
    sendMedia(res, await this.articles.publishedVideo(id, quality), 'video/mp4');
  }

  // The player makes many Range requests, all through the website server's one IP: no request limit here
  @SkipThrottle()
  @Get('articles/:id/poster')
  @ApiProduces('image/jpeg')
  async poster(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    await this.content.assertPublicEnabled();
    sendMedia(res, await this.articles.publishedPoster(id), 'image/jpeg');
  }

  // Gallery pictures: never change once uploaded (a new picture gets a new id), so browsers may keep them
  @SkipThrottle()
  @Get('articles/:id/images/:imageId')
  @ApiProduces('image/*')
  async image(@Param('id', ParseUUIDPipe) id: string, @Param('imageId', ParseUUIDPipe) imageId: string, @Res() res: Response): Promise<void> {
    await this.content.assertPublicEnabled();
    const { path, type } = await this.articles.publishedImage(id, imageId, false);
    sendMedia(res, path, type);
  }

  @SkipThrottle()
  @Get('articles/:id/images/:imageId/thumb')
  @ApiProduces('image/*')
  async imageThumb(@Param('id', ParseUUIDPipe) id: string, @Param('imageId', ParseUUIDPipe) imageId: string, @Res() res: Response): Promise<void> {
    await this.content.assertPublicEnabled();
    const { path, type } = await this.articles.publishedImage(id, imageId, true);
    sendMedia(res, path, type);
  }

  @Get('articles/:id/cover')
  @ApiProduces('image/*')
  async cover(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    await this.content.assertPublicEnabled();
    return sendImage(res, await this.articles.publishedCover(id));
  }
}
