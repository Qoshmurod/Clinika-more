import { StreamableFile } from '@nestjs/common';
import { Response } from 'express';

/** RFC 5987 value: encodeURIComponent leaves ' ( ) * unescaped, which are not attr-chars. */
const encodeRfc5987 = (value: string): string =>
  encodeURIComponent(value).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** `attachment` with an ASCII fallback name and the real UTF-8 name (`filename*`). */
export const contentDisposition = (name: string): string => {
  const fallback = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeRfc5987(name)}`;
};

/**
 * Stored upload → download response. Always `attachment` (never rendered inline) with `nosniff`,
 * so an uploaded file cannot run as a page of this origin.
 */
export const sendFile = (res: Response, file: { name: string; mime: string; data: Buffer }): StreamableFile => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  return new StreamableFile(file.data, {
    type: file.mime || 'application/octet-stream',
    disposition: contentDisposition(file.name),
    length: file.data.length,
  });
};
