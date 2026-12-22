/** Qualities the site offers (short side in pixels, as in "1080p"), best first. */
export const QUALITY_LADDER = [2160, 1440, 1080, 720, 480, 360] as const;
export type Quality = (typeof QUALITY_LADDER)[number];

/** Peak bitrate per quality (kbit/s) — CRF does the work, this only caps busy scenes. */
const MAX_KBPS: Record<Quality, number> = { 2160: 18000, 1440: 10000, 1080: 5000, 720: 3000, 480: 1500, 360: 900 };

/**
 * Highest quality the server makes. 1440p by default: a 4 GB RAM server converts it comfortably, while 4K needs about
 * twice the memory and time. A 4K upload is still accepted and becomes 1440p…360p. Set WEBSITE_VIDEO_MAX_QUALITY=2160
 * on a stronger server.
 */
export function maxQuality(): Quality {
  const v = Number(process.env.WEBSITE_VIDEO_MAX_QUALITY || 1440);
  return isQuality(v) ? v : 1440;
}

/**
 * Qualities to make for a video of this size: every step of the ladder up to the video's own short side
 * (never upscaled) and up to `cap`, at least the smallest one. Vertical phone videos use the short side too (1080×1920 → 1080p).
 */
export function qualitiesFor(width: number, height: number, cap: Quality = maxQuality()): Quality[] {
  const short = Math.min(width, height);
  const fit = QUALITY_LADDER.filter((q) => q <= cap && q <= short + 8);
  return fit.length ? [...fit] : [360];
}

export function maxKbps(q: Quality): number {
  return MAX_KBPS[q];
}

/** Relative encoding work, to turn per-quality progress into one percentage. */
export function workOf(q: Quality): number {
  return (q * q * 16) / 9;
}

export const isQuality = (v: number): v is Quality => (QUALITY_LADDER as readonly number[]).includes(v);
