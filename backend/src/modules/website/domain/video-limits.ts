/**
 * Article video: up to 10 minutes and 4 GB (a 10-minute 4K phone video fits), uploaded in 8 MB chunks that pass
 * nginx's 32 MB body limit. Any common format is accepted: the server converts it to H.264 MP4 in several qualities.
 */
export const VIDEO_LIMITS = {
  MAX_SECONDS: 600,
  MAX_BYTES: 4 * 1024 * 1024 * 1024,
  CHUNK_BYTES: 8 * 1024 * 1024,
  /** Free disk needed to accept an upload: the original plus all qualities, with room to spare. */
  DISK_FACTOR: 2.5,
} as const;
