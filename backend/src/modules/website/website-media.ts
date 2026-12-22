import { mkdir, rm } from 'fs/promises';
import { join, resolve } from 'path';
import type { ImageExt } from './domain/article-images';
import type { Quality } from './domain/video-ladder';

/**
 * Where article videos live on disk. Docker: the named volume "websitemedia" at /app/storage/website
 * (docker-compose.yml); locally ./storage/website. Override with WEBSITE_MEDIA_DIR.
 *
 *   videos/<articleId>/source.<ext>   the uploaded original, deleted once the qualities are made
 *   videos/<articleId>/<quality>.mp4  H.264 / AAC, "faststart" (plays while downloading)
 *   videos/<articleId>/poster.jpg     a frame for the player before it starts
 *   uploads/<uploadId>.part           chunks being received
 *   images/<articleId>/<id>.<ext>     gallery picture (≤ 2048 px), <id>_thumb.<ext> its 640 px preview
 */
export const mediaDir = (): string => resolve(process.env.WEBSITE_MEDIA_DIR || join(process.cwd(), 'storage', 'website'));
export const videoDir = (articleId: string): string => join(mediaDir(), 'videos', articleId);
export const sourcePath = (articleId: string, ext: string): string => join(videoDir(articleId), `source.${ext}`);
export const renditionPath = (articleId: string, q: Quality): string => join(videoDir(articleId), `${q}.mp4`);
export const posterPath = (articleId: string): string => join(videoDir(articleId), 'poster.jpg');
export const uploadPath = (uploadId: string): string => join(mediaDir(), 'uploads', `${uploadId}.part`);
export const imageDir = (articleId: string): string => join(mediaDir(), 'images', articleId);
export const imagePath = (articleId: string, imageId: string, ext: ImageExt, thumb = false): string =>
  join(imageDir(articleId), `${imageId}${thumb ? '_thumb' : ''}.${ext}`);
export const removeImageFiles = (articleId: string): Promise<void> => removeQuietly(imageDir(articleId));
/** One-file layout of the first video version (videos/<id>.mp4); converted on start-up. */
export const legacyVideoPath = (articleId: string): string => join(mediaDir(), 'videos', `${articleId}.mp4`);

export async function ensureMediaDirs(): Promise<void> {
  await mkdir(join(mediaDir(), 'videos'), { recursive: true });
  await mkdir(join(mediaDir(), 'uploads'), { recursive: true });
}

export const removeQuietly = (path: string): Promise<void> => rm(path, { force: true, recursive: true }).catch(() => undefined);
export const removeVideoFiles = async (articleId: string): Promise<void> => {
  await removeQuietly(videoDir(articleId));
  await removeQuietly(legacyVideoPath(articleId));
};

export const mkdirVideo = (articleId: string): Promise<string | undefined> => mkdir(videoDir(articleId), { recursive: true });
