import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDate, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { EmptyToNull, ToBoolean, Trim } from '../../../common/dto/transforms';
import { IsBase64Image } from '../../../common/validators/base64-image.validator';
import { IMAGE_LIMITS } from '../domain/article-images';
import { VIDEO_LIMITS } from '../domain/video-limits';
import { SITE_URL_PATTERN } from '../domain/site-settings';
import { WEBSITE_LOCALES, WebsiteLocale } from '../domain/website-locales';

export const ARTICLE_LIMITS = { TITLE: 200, EXCERPT: 500, CONTENT: 50_000, SITE_TEXT: 300, ABOUT: 5_000 } as const;

export class CreateArticleDto {
  @ApiProperty({ example: 'Yangi kardiologiya bo‘limi ochildi' }) @Trim() @IsString() @Length(3, ARTICLE_LIMITS.TITLE) title: string;
  @ApiProperty({ enum: WEBSITE_LOCALES }) @IsIn(WEBSITE_LOCALES) locale: WebsiteLocale;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(ARTICLE_LIMITS.EXCERPT) excerpt?: string | null;
  @ApiProperty({ description: 'Blank line = paragraph, "## " = heading, "- " = list item' })
  @IsString()
  @Length(0, ARTICLE_LIMITS.CONTENT) // may be empty: a post of only pictures or a video
  content: string;
  @ApiPropertyOptional({ nullable: true, description: 'Base64 data URL (jpeg/png/webp, ≤ 2 MB); null removes it' })
  @IsOptional()
  @IsBase64Image()
  coverImage?: string | null;
  @ApiPropertyOptional({ description: 'Custom URL part; generated from the title when empty' })
  @IsOptional()
  @EmptyToNull()
  @IsString()
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, { message: 'slug may contain only a-z, 0-9 and single dashes' })
  @MaxLength(120)
  slug?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPublished?: boolean;
  @ApiPropertyOptional({ nullable: true, description: 'When the article is removed from the site and deleted (ISO date-time, in the future); null = no limit' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  expiresAt?: Date | null;
}

export class UpdateArticleDto extends PartialType(CreateArticleDto) {}

export class ArticleQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: WEBSITE_LOCALES }) @IsOptional() @IsIn(WEBSITE_LOCALES) locale?: WebsiteLocale;
  @ApiPropertyOptional() @IsOptional() @ToBoolean() @IsBoolean() isPublished?: boolean;
}

export class PublicArticleQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: WEBSITE_LOCALES, default: 'uz' }) @IsOptional() @IsIn(WEBSITE_LOCALES) locale: WebsiteLocale = 'uz';
}

export class SiteTextsDto {
  @ApiProperty() @Trim() @IsString() @MaxLength(ARTICLE_LIMITS.SITE_TEXT) heroTitle: string;
  @ApiProperty() @Trim() @IsString() @MaxLength(ARTICLE_LIMITS.SITE_TEXT) heroText: string;
  @ApiProperty() @Trim() @IsString() @MaxLength(ARTICLE_LIMITS.ABOUT) about: string;
}

export class UpdateSiteContentDto {
  @ApiProperty({ type: SiteTextsDto }) @ValidateNested() @Type(() => SiteTextsDto) uz: SiteTextsDto;
  @ApiProperty({ type: SiteTextsDto }) @ValidateNested() @Type(() => SiteTextsDto) ru: SiteTextsDto;
  @ApiProperty({ type: SiteTextsDto }) @ValidateNested() @Type(() => SiteTextsDto) en: SiteTextsDto;
  @ApiProperty({ type: SiteTextsDto }) @ValidateNested() @Type(() => SiteTextsDto) tr: SiteTextsDto;
}

export class UpdateWebsiteSettingsDto {
  @ApiProperty({ description: 'Off: the public website API answers 503' }) @IsBoolean() enabled: boolean;
  @ApiProperty({ example: 'https://klinika.uz', description: 'Public address of the website; empty string clears it' })
  @Trim()
  @IsString()
  @MaxLength(200)
  @Matches(new RegExp(`^$|${SITE_URL_PATTERN.source}`, 'i'), { message: 'siteUrl must start with http:// or https://' })
  siteUrl: string;

  @ApiProperty({ required: false, description: 'Title the public site shows; empty falls back to the clinic name' })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  siteName?: string;

  @ApiProperty({ required: false, example: '@klinika', description: "The site's own Telegram: @name or a full link; empty hides it" })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  telegram?: string;

  @ApiProperty({ required: false, example: '@klinika', description: "The site's own Instagram: @name or a full link; empty hides it" })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  instagram?: string;

  @ApiProperty({ required: false, example: 'klinika', description: "The site's own Facebook: page name or a full link; empty hides it" })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  facebook?: string;
}

export class StartVideoDto {
  @ApiProperty({ description: 'File size in bytes', maximum: VIDEO_LIMITS.MAX_BYTES })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(VIDEO_LIMITS.MAX_BYTES)
  size: number;
}

/** Fields sent with a gallery picture (multipart: "file" and "thumb"). */
export class AddImageDto {
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) @Max(IMAGE_LIMITS.MAX_SIDE) width: number;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) @Max(IMAGE_LIMITS.MAX_SIDE) height: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(IMAGE_LIMITS.CAPTION) caption?: string;
}

export class ImageOrderItemDto {
  @ApiProperty() @IsUUID() id: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(IMAGE_LIMITS.CAPTION) caption?: string;
}

export class UpdateImagesDto {
  @ApiProperty({ type: [ImageOrderItemDto], description: 'Gallery order (first = picture 1) and captions' })
  @IsArray()
  @ArrayMaxSize(IMAGE_LIMITS.MAX_PER_ARTICLE)
  @ValidateNested({ each: true })
  @Type(() => ImageOrderItemDto)
  images: ImageOrderItemDto[];
}
