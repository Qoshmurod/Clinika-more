import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { appendFile, mkdir, readdir, rename, stat, statfs, writeFile } from 'fs/promises';
import { join } from 'path';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike, resolveSort } from '../../common/dto/pagination-query.dto';
import { RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService, diffObjects } from '../audit/audit.service';
import { ArticleImage, IMAGE_LIMITS, IMAGE_MIME, reorderImages, sniffImage } from './domain/article-images';
import { isQuality, Quality } from './domain/video-ladder';
import { VIDEO_LIMITS } from './domain/video-limits';
import { slugify, uniqueSlug } from './domain/slug';
import { AddImageDto, ArticleQueryDto, CreateArticleDto, PublicArticleQueryDto, UpdateArticleDto, UpdateImagesDto } from './dto/article.dto';
import { Article } from './entities/article.entity';
import { VideoTranscoderService } from './video-transcoder.service';
import { probeVideo } from './video-probe';
import {
  ensureMediaDirs,
  imageDir,
  imagePath,
  mediaDir,
  mkdirVideo,
  posterPath,
  removeImageFiles,
  removeQuietly,
  removeVideoFiles,
  renditionPath,
  sourcePath,
  uploadPath,
} from './website-media';

/** A video being uploaded in chunks (kept in memory: an upload interrupted by a restart is simply started again). */
interface VideoUpload {
  articleId: string;
  size: number;
  received: number;
  startedAt: number;
}
const UPLOAD_TTL_MS = 6 * 60 * 60 * 1000;

const SORTS = { createdAt: 'a.createdAt', publishedAt: 'a.publishedAt', title: 'a.title' };
const AUDIT_FIELDS = ['title', 'locale', 'excerpt', 'slug', 'isPublished', 'hasCover', 'expiresAt'];
/** Shown on the site: published and not expired. */
const VISIBLE = 'a.isPublished = true AND (a.expiresAt IS NULL OR a.expiresAt > now())';
const DATA_URL = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/;

/** Public list / page shape: no cover bytes, no author. */
export interface PublicArticle {
  id: string;
  slug: string;
  locale: string;
  title: string;
  excerpt: string | null;
  hasCover: boolean;
  hasVideo: boolean;
  videoDuration: number | null;
  /** Qualities to choose from in the player (2160 … 360), best first; empty without a ready video. */
  videoQualities: number[];
  videoWidth: number | null;
  videoHeight: number | null;
  /** Gallery in the order shown: picture N is images[N-1] ("[rasm N]" in the text). */
  images: { id: string; width: number; height: number; caption: string }[];
  publishedAt: Date | null;
  updatedAt: Date;
  content?: string;
}

const toPublic = (a: Article, withContent: boolean): PublicArticle => ({
  id: a.id,
  slug: a.slug,
  locale: a.locale,
  title: a.title,
  excerpt: a.excerpt,
  hasCover: a.hasCover,
  hasVideo: a.hasVideo,
  videoDuration: a.hasVideo ? a.videoDuration : null,
  videoQualities: a.hasVideo ? a.videoQualities : [],
  videoWidth: a.hasVideo ? a.videoWidth : null,
  videoHeight: a.hasVideo ? a.videoHeight : null,
  images: (a.images ?? []).map(({ id, width, height, caption }) => ({ id, width, height, caption })),
  publishedAt: a.publishedAt,
  updatedAt: a.updatedAt,
  ...(withContent ? { content: a.content } : {}),
});

@Injectable()
export class ArticlesService {
  private readonly logger = new Logger('WebsiteArticles');
  private readonly uploads = new Map<string, VideoUpload>();

  constructor(
    @InjectRepository(Article) private readonly repo: Repository<Article>,
    private readonly transcoder: VideoTranscoderService,
    private readonly audit: AuditService,
  ) {}

  // ───────────── staff (WEBSITE_MANAGE) ─────────────

  async findAll(query: ArticleQueryDto): Promise<Paginated<Article>> {
    const qb = this.repo.createQueryBuilder('a').leftJoin('a.createdBy', 'cb').addSelect(['cb.id', 'cb.firstName', 'cb.lastName']);
    if (query.locale) qb.andWhere('a.locale = :locale', { locale: query.locale });
    if (query.isPublished !== undefined) qb.andWhere('a.isPublished = :p', { p: query.isPublished });
    if (query.search) {
      qb.andWhere("(a.title ILIKE :s ESCAPE '\\' OR a.excerpt ILIKE :s ESCAPE '\\')", { s: `%${escapeLike(query.search)}%` });
    }
    qb.orderBy(resolveSort(query.sortBy, SORTS), query.sortOrder).addOrderBy('a.id').skip(query.skip).take(query.limit);
    const [items, total] = await qb.getManyAndCount();
    return paginated(items, total, query.page, query.limit);
  }

  /** With the cover data URL, for the edit form. */
  async findOne(id: string): Promise<Article> {
    const article = await this.repo.createQueryBuilder('a').addSelect('a.coverImage').where('a.id = :id', { id }).getOne();
    if (!article) throw new NotFoundException('Article not found');
    return article;
  }

  private checkExpiry(value: Date | null | undefined): void {
    if (value && value.getTime() <= Date.now()) throw new BadRequestException('expiresAt must be in the future');
  }

  async create(dto: CreateArticleDto, actorId: string, meta: RequestMeta): Promise<Article> {
    this.checkExpiry(dto.expiresAt);
    const isPublished = dto.isPublished ?? false;
    const article = this.repo.create({
      title: dto.title,
      locale: dto.locale,
      excerpt: dto.excerpt ?? null,
      content: dto.content,
      coverImage: dto.coverImage ?? null,
      hasCover: !!dto.coverImage,
      slug: await this.freeSlug(dto.slug || slugify(dto.title)),
      isPublished,
      publishedAt: isPublished ? new Date() : null,
      expiresAt: dto.expiresAt ?? null,
      createdById: actorId,
    });
    const saved = await this.repo.save(article);
    await this.audit.log({
      userId: actorId,
      action: AuditAction.CREATE,
      module: AUDIT_MODULES.WEBSITE,
      entity: 'Article',
      entityId: saved.id,
      newValue: { title: saved.title, locale: saved.locale, slug: saved.slug, isPublished: saved.isPublished },
      description: `Article created: ${saved.title}`,
      meta,
    });
    return this.findOne(saved.id);
  }

  async update(id: string, dto: UpdateArticleDto, actorId: string, meta: RequestMeta): Promise<Article> {
    const article = await this.findOne(id);
    const before = { ...article };
    if (dto.title !== undefined) article.title = dto.title;
    if (dto.locale !== undefined) article.locale = dto.locale;
    if (dto.excerpt !== undefined) article.excerpt = dto.excerpt ?? null;
    if (dto.content !== undefined) article.content = dto.content;
    if (dto.coverImage !== undefined) {
      article.coverImage = dto.coverImage ?? null;
      article.hasCover = !!dto.coverImage;
    }
    if (dto.slug && dto.slug !== article.slug) article.slug = await this.freeSlug(dto.slug, id);
    if (dto.expiresAt !== undefined) {
      const changed = (dto.expiresAt?.getTime() ?? null) !== (article.expiresAt?.getTime() ?? null);
      if (changed) this.checkExpiry(dto.expiresAt);
      article.expiresAt = dto.expiresAt ?? null;
    }
    if (dto.isPublished !== undefined && dto.isPublished !== article.isPublished) {
      article.isPublished = dto.isPublished;
      // The first publication date stays when an article is hidden and shown again
      if (dto.isPublished && !article.publishedAt) article.publishedAt = new Date();
    }
    await this.repo.save(article);
    const diff = diffObjects(before, article, AUDIT_FIELDS);
    const contentChanged = before.content !== article.content;
    if (Object.keys(diff.newValue).length || contentChanged) {
      await this.audit.log({
        userId: actorId,
        action: AuditAction.UPDATE,
        module: AUDIT_MODULES.WEBSITE,
        entity: 'Article',
        entityId: id,
        ...diff,
        description: `Article updated: ${article.title}${contentChanged ? ' (text)' : ''}`,
        meta,
      });
    }
    return this.findOne(id);
  }

  async remove(id: string, actorId: string, meta: RequestMeta): Promise<{ ok: true }> {
    const article = await this.repo.findOne({ where: { id } });
    if (!article) throw new NotFoundException('Article not found');
    this.transcoder.cancel(id);
    await this.repo.delete(id);
    await removeVideoFiles(id);
    await removeImageFiles(id);
    await this.audit.log({
      userId: actorId,
      action: AuditAction.DELETE,
      module: AUDIT_MODULES.WEBSITE,
      entity: 'Article',
      entityId: id,
      oldValue: { title: article.title, locale: article.locale, slug: article.slug, isPublished: article.isPublished },
      description: `Article deleted: ${article.title}`,
      meta,
    });
    return { ok: true };
  }

  // ───────────── public website ─────────────

  async findPublished(query: PublicArticleQueryDto): Promise<Paginated<PublicArticle>> {
    const [items, total] = await this.repo
      .createQueryBuilder('a')
      .where(`${VISIBLE} AND a.locale = :locale`, { locale: query.locale })
      .orderBy('a.publishedAt', 'DESC')
      .addOrderBy('a.id')
      .skip(query.skip)
      .take(query.limit)
      .getManyAndCount();
    return paginated(items.map((a) => toPublic(a, false)), total, query.page, query.limit);
  }

  async findPublishedBySlug(slug: string): Promise<PublicArticle> {
    const article = await this.repo.createQueryBuilder('a').where(`${VISIBLE} AND a.slug = :slug`, { slug }).getOne();
    if (!article) throw new NotFoundException('Article not found');
    return toPublic(article, true);
  }

  /** Cover bytes of a published article (the website shows it with <img>). */
  async publishedCover(id: string): Promise<{ mime: string; data: Buffer }> {
    const article = await this.repo
      .createQueryBuilder('a')
      .addSelect('a.coverImage')
      .where(`${VISIBLE} AND a.id = :id`, { id })
      .getOne();
    const match = article?.coverImage ? DATA_URL.exec(article.coverImage) : null;
    if (!match) throw new NotFoundException('Cover not found');
    return { mime: match[1], data: Buffer.from(match[2], 'base64') };
  }

  // ───────────── video (chunked upload, file on disk) ─────────────

  async startVideo(id: string, size: number): Promise<{ uploadId: string; chunkSize: number }> {
    await this.findOne(id);
    if (size > VIDEO_LIMITS.MAX_BYTES) throw new BadRequestException('Video is larger than 4 GB');
    await ensureMediaDirs();
    const disk = await statfs(mediaDir()).catch(() => null);
    if (disk && disk.bavail * disk.bsize < size * VIDEO_LIMITS.DISK_FACTOR) {
      throw new BadRequestException('Not enough free disk space on the server for this video');
    }
    const uploadId = randomUUID();
    await writeFile(uploadPath(uploadId), Buffer.alloc(0));
    this.uploads.set(uploadId, { articleId: id, size, received: 0, startedAt: Date.now() });
    return { uploadId, chunkSize: VIDEO_LIMITS.CHUNK_BYTES };
  }

  async appendVideoChunk(id: string, uploadId: string, offset: number, chunk: Buffer): Promise<{ received: number }> {
    const upload = this.uploads.get(uploadId);
    if (!upload || upload.articleId !== id) throw new NotFoundException('Upload not found; start again');
    if (offset !== upload.received) throw new ConflictException(`Expected offset ${upload.received}`);
    if (!chunk.length || chunk.length > VIDEO_LIMITS.CHUNK_BYTES || upload.received + chunk.length > upload.size) {
      throw new BadRequestException('Wrong chunk size');
    }
    await appendFile(uploadPath(uploadId), chunk);
    upload.received += chunk.length;
    return { received: upload.received };
  }

  /**
   * Checks the uploaded file (a video, at most 10 minutes) and queues it for conversion into qualities.
   * The article shows the video on the site once the conversion is done (videoStatus "ready").
   */
  async finishVideo(id: string, uploadId: string, actorId: string, meta: RequestMeta): Promise<Article> {
    const upload = this.uploads.get(uploadId);
    if (!upload || upload.articleId !== id) throw new NotFoundException('Upload not found; start again');
    this.uploads.delete(uploadId);
    const tmp = uploadPath(uploadId);
    try {
      if (upload.received !== upload.size) throw new BadRequestException('Video is not fully uploaded');
      const info = await probeVideo(tmp);
      if (!info) throw new BadRequestException('This file is not a video that can be read');
      if (info.duration > VIDEO_LIMITS.MAX_SECONDS + 1) throw new BadRequestException('Video is longer than 10 minutes');
      const article = await this.findOne(id);
      this.transcoder.cancel(id);
      await removeVideoFiles(id);
      await mkdirVideo(id);
      await rename(tmp, sourcePath(id, 'video'));
      Object.assign(article, {
        hasVideo: false,
        videoStatus: 'processing',
        videoProgress: 0,
        videoQualities: [],
        videoSize: upload.size,
        videoDuration: Math.round(info.duration),
        videoWidth: info.width,
        videoHeight: info.height,
      });
      await this.repo.save(article);
      this.transcoder.enqueue(id);
      await this.audit.log({
        userId: actorId,
        action: AuditAction.UPDATE,
        module: AUDIT_MODULES.WEBSITE,
        entity: 'Article',
        entityId: id,
        newValue: { video: `${Math.round(info.duration)} s, ${info.width}×${info.height}, ${(upload.size / 1024 / 1024).toFixed(1)} MB` },
        description: `Article video uploaded: ${article.title}`,
        meta,
      });
      return this.findOne(id);
    } finally {
      await removeQuietly(tmp);
    }
  }

  async removeVideo(id: string, actorId: string, meta: RequestMeta): Promise<Article> {
    const article = await this.findOne(id);
    this.transcoder.cancel(id);
    await removeVideoFiles(id);
    if (article.hasVideo || article.videoStatus) {
      Object.assign(article, {
        hasVideo: false,
        videoStatus: null,
        videoProgress: null,
        videoQualities: [],
        videoSize: null,
        videoDuration: null,
        videoWidth: null,
        videoHeight: null,
      });
      await this.repo.save(article);
      await this.audit.log({
        userId: actorId,
        action: AuditAction.UPDATE,
        module: AUDIT_MODULES.WEBSITE,
        entity: 'Article',
        entityId: id,
        description: `Article video removed: ${article.title}`,
        meta,
      });
    }
    return this.findOne(id);
  }

  /**
   * File of one quality of a published article's video (served with Range support). Without a quality — or with
   * one that was not made — the best one up to 1080p, which suits most screens.
   */
  async publishedVideo(id: string, wanted?: number): Promise<string> {
    const article = await this.repo
      .createQueryBuilder('a')
      .select(['a.id', 'a.videoQualities'])
      .where(`${VISIBLE} AND a.hasVideo = true AND a.id = :id`, { id })
      .getOne();
    const made = (article?.videoQualities ?? []).filter(isQuality);
    if (!made.length) throw new NotFoundException('Video not found');
    const q: Quality = wanted && made.includes(wanted as Quality) ? (wanted as Quality) : (made.find((m) => m <= 1080) ?? made[made.length - 1]);
    const path = renditionPath(id, q);
    if (!(await stat(path).catch(() => null))) throw new NotFoundException('Video not found');
    return path;
  }

  /** A frame of the video, shown by the player before it starts. */
  async publishedPoster(id: string): Promise<string> {
    const article = await this.repo.createQueryBuilder('a').select('a.id').where(`${VISIBLE} AND a.hasVideo = true AND a.id = :id`, { id }).getOne();
    const path = posterPath(id);
    if (!article || !(await stat(path).catch(() => null))) throw new NotFoundException('Poster not found');
    return path;
  }

  // ───────────── gallery (pictures on disk, list on the article) ─────────────

  /** Adds one picture (already resized by the staff app) at the end of the gallery. */
  async addImage(id: string, full: Buffer, thumb: Buffer, dto: AddImageDto, actorId: string, meta: RequestMeta): Promise<Article> {
    const article = await this.findOne(id);
    const images = article.images ?? [];
    if (images.length >= IMAGE_LIMITS.MAX_PER_ARTICLE) throw new BadRequestException(`At most ${IMAGE_LIMITS.MAX_PER_ARTICLE} pictures per article`);
    const ext = sniffImage(full);
    const thumbExt = sniffImage(thumb);
    if (!ext || !thumbExt) throw new BadRequestException('Only JPEG, PNG or WebP pictures are accepted');
    if (thumbExt !== ext) throw new BadRequestException('Picture and preview must be of the same type');
    const image: ArticleImage = { id: randomUUID(), width: dto.width, height: dto.height, caption: (dto.caption ?? '').trim(), ext, size: full.length };
    await mkdir(imageDir(id), { recursive: true });
    await writeFile(imagePath(id, image.id, ext), full);
    await writeFile(imagePath(id, image.id, ext, true), thumb);
    article.images = [...images, image];
    await this.repo.save(article);
    await this.audit.log({
      userId: actorId,
      action: AuditAction.UPDATE,
      module: AUDIT_MODULES.WEBSITE,
      entity: 'Article',
      entityId: id,
      newValue: { picture: `${image.width}×${image.height}, ${(image.size / 1024).toFixed(0)} KB` },
      description: `Article picture added (${article.images.length}): ${article.title}`,
      meta,
    });
    return this.findOne(id);
  }

  /** Gallery order and captions. */
  async updateImages(id: string, dto: UpdateImagesDto): Promise<Article> {
    const article = await this.findOne(id);
    article.images = reorderImages(article.images ?? [], dto.images);
    await this.repo.save(article);
    return this.findOne(id);
  }

  async removeImage(id: string, imageId: string, actorId: string, meta: RequestMeta): Promise<Article> {
    const article = await this.findOne(id);
    const image = (article.images ?? []).find((img) => img.id === imageId);
    if (!image) throw new NotFoundException('Picture not found');
    article.images = article.images.filter((img) => img.id !== imageId);
    await this.repo.save(article);
    await removeQuietly(imagePath(id, imageId, image.ext));
    await removeQuietly(imagePath(id, imageId, image.ext, true));
    await this.audit.log({
      userId: actorId,
      action: AuditAction.UPDATE,
      module: AUDIT_MODULES.WEBSITE,
      entity: 'Article',
      entityId: id,
      description: `Article picture removed: ${article.title}`,
      meta,
    });
    return this.findOne(id);
  }

  /** File of a gallery picture (or its preview): of an article shown on the site, or of any article for the staff app. */
  async publishedImage(id: string, imageId: string, thumb: boolean, onlyVisible = true): Promise<{ path: string; type: string }> {
    const article = await this.repo
      .createQueryBuilder('a')
      .select(['a.id', 'a.images'])
      .where(`${onlyVisible ? `${VISIBLE} AND ` : ''}a.id = :id`, { id })
      .getOne();
    const image = article?.images?.find((img) => img.id === imageId);
    if (!image) throw new NotFoundException('Picture not found');
    const path = imagePath(id, imageId, image.ext, thumb);
    if (!(await stat(path).catch(() => null))) throw new NotFoundException('Picture not found');
    return { path, type: IMAGE_MIME[image.ext] };
  }

  // ───────────── automatic clean-up ─────────────

  /** Deletes articles whose expiry has passed, with cover and video (the site already stopped showing them). */
  async purgeExpired(now = new Date()): Promise<number> {
    const victims = await this.repo
      .createQueryBuilder('a')
      .select(['a.id', 'a.title', 'a.locale', 'a.slug', 'a.expiresAt'])
      .where('a.expiresAt IS NOT NULL AND a.expiresAt <= :now', { now })
      .getMany();
    for (const a of victims) {
      this.transcoder.cancel(a.id);
      await this.repo.delete(a.id);
      await removeVideoFiles(a.id);
      await removeImageFiles(a.id);
      await this.audit.log({
        userId: null,
        action: AuditAction.DELETE,
        module: AUDIT_MODULES.WEBSITE,
        entity: 'Article',
        entityId: a.id,
        oldValue: { title: a.title, locale: a.locale, slug: a.slug, expiresAt: a.expiresAt },
        description: `Article deleted automatically (its time on the site ended): ${a.title}`,
        meta: null,
      });
    }
    if (victims.length) this.logger.log(`Clean-up: ${victims.length} expired article(s) deleted`);
    return victims.length;
  }

  /** Unfinished uploads older than 6 hours (browser closed mid-way) and their temp files. */
  async purgeStaleUploads(now = Date.now()): Promise<void> {
    for (const [id, u] of this.uploads) if (now - u.startedAt > UPLOAD_TTL_MS) this.uploads.delete(id);
    const dir = join(mediaDir(), 'uploads');
    const names = await readdir(dir).catch(() => [] as string[]);
    for (const name of names) {
      const path = join(dir, name);
      const info = await stat(path).catch(() => null);
      if (info && now - info.mtimeMs > UPLOAD_TTL_MS && !this.uploads.has(name.replace(/\.part$/, ''))) await removeQuietly(path);
    }
  }

  private async freeSlug(wanted: string, excludeId?: string): Promise<string> {
    const qb = this.repo.createQueryBuilder('a').select('a.slug', 'slug').where('(a.slug = :s OR a.slug LIKE :p)', { s: wanted, p: `${escapeLike(wanted)}-%` });
    if (excludeId) qb.andWhere('a.id <> :id', { id: excludeId });
    const rows = await qb.getRawMany<{ slug: string }>();
    return uniqueSlug(wanted, new Set(rows.map((r) => r.slug)));
  }
}
