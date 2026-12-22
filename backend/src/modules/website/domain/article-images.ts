/** One picture of an article's gallery. The files live on disk (website-media.ts); this list is stored on the article. */
export interface ArticleImage {
  id: string;
  /** Size of the full picture in pixels, for layout before it loads. */
  width: number;
  height: number;
  /** Shown under the picture and read by screen readers; may be empty. */
  caption: string;
  ext: ImageExt;
  /** Bytes of the full picture. */
  size: number;
}

export type ImageExt = 'jpg' | 'png' | 'webp';

/**
 * The staff app resizes pictures before upload (2048 px full, 640 px thumbnail), so these limits are generous.
 * 30 pictures × ~1 MB stays small next to the video files.
 */
export const IMAGE_LIMITS = {
  MAX_PER_ARTICLE: 30,
  MAX_BYTES: 8 * 1024 * 1024,
  CAPTION: 300,
  MAX_SIDE: 12000,
} as const;

export const IMAGE_MIME: Record<ImageExt, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** Picture type from its first bytes (never from the name or the type the browser claims). */
export function sniffImage(data: Buffer): ImageExt | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpg';
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (data.length >= 12 && data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** Order and captions from the staff app: the listed pictures first, in this order; any others keep their order after them. */
export function reorderImages(current: ArticleImage[], wanted: { id: string; caption?: string }[], captionLimit: number = IMAGE_LIMITS.CAPTION): ArticleImage[] {
  const byId = new Map(current.map((img) => [img.id, img]));
  const seen = new Set<string>();
  const result: ArticleImage[] = [];
  for (const w of wanted) {
    const img = byId.get(w.id);
    if (!img || seen.has(w.id)) continue;
    seen.add(w.id);
    result.push({ ...img, caption: w.caption !== undefined ? w.caption.trim().slice(0, captionLimit) : img.caption });
  }
  for (const img of current) if (!seen.has(img.id)) result.push(img);
  return result;
}
