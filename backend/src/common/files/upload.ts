import { BadRequestException, CallHandler, ExecutionContext, Injectable, mixin, NestInterceptor, Type } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { extname } from 'path';
import type { Observable } from 'rxjs';
import { parserBusy } from './table-reader';

/** Upload size limit for every file endpoint (enforced by multer while streaming → 413). */
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

/**
 * Multipart uploads held in memory at once (from the first byte until the response is sent): 2 × 15 MB. A third
 * concurrent upload gets 503 PARSER_BUSY before its body is read. Part of the memory budget in table-reader.ts.
 */
export const UPLOAD_LIMITS = { CONCURRENT: 2 } as const;
let uploadsInFlight = 0;

export type FileKind = 'pdf' | 'doc' | 'docx' | 'xls' | 'xlsx' | 'csv' | 'jpg' | 'png' | 'webp';

export type UploadedFileMap = Partial<Record<string, Express.Multer.File[]>>;

const startsWith = (data: Buffer, bytes: number[], offset = 0): boolean => bytes.every((b, i) => data[offset + i] === b);
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE2 = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));
const TEXT_SNIFF_BYTES = 4096;

interface KindRule {
  extensions: string[];
  /** MIME types browsers send for this kind (`application/octet-stream` is accepted for every kind, see `assertFileType`). */
  mimes: string[];
  /** Stored and served MIME — never the client supplied one. */
  mime: string;
  /** Content check of the first bytes. */
  signature: (data: Buffer) => boolean;
}

const RULES: Record<FileKind, KindRule> = {
  pdf: {
    extensions: ['pdf'],
    mimes: ['application/pdf', 'application/x-pdf'],
    mime: 'application/pdf',
    signature: (d) => d.subarray(0, 1024).includes('%PDF-'),
  },
  doc: { extensions: ['doc'], mimes: ['application/msword'], mime: 'application/msword', signature: (d) => startsWith(d, OLE2) },
  docx: {
    extensions: ['docx'],
    mimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    signature: (d) => startsWith(d, ZIP),
  },
  xls: {
    extensions: ['xls'],
    mimes: ['application/vnd.ms-excel', 'application/excel', 'application/x-excel', 'application/x-msexcel'],
    mime: 'application/vnd.ms-excel',
    signature: (d) => startsWith(d, OLE2),
  },
  xlsx: {
    extensions: ['xlsx'],
    mimes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    signature: (d) => startsWith(d, ZIP),
  },
  csv: {
    extensions: ['csv'],
    mimes: ['text/csv', 'text/plain', 'application/csv', 'text/x-csv', 'application/x-csv', 'text/comma-separated-values', 'application/vnd.ms-excel'],
    mime: 'text/csv',
    // plain text: no NUL bytes
    signature: (d) => !d.subarray(0, TEXT_SNIFF_BYTES).includes(0),
  },
  jpg: { extensions: ['jpg', 'jpeg'], mimes: ['image/jpeg', 'image/pjpeg'], mime: 'image/jpeg', signature: (d) => startsWith(d, [0xff, 0xd8, 0xff]) },
  png: {
    extensions: ['png'],
    mimes: ['image/png'],
    mime: 'image/png',
    signature: (d) => startsWith(d, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  webp: {
    extensions: ['webp'],
    mimes: ['image/webp'],
    mime: 'image/webp',
    signature: (d) => startsWith(d, ascii('RIFF')) && startsWith(d, ascii('WEBP'), 8),
  },
};

/** File kinds of a contract document / guarantee letter (spec §6.2, §7.2). */
export const DOCUMENT_KINDS: FileKind[] = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'jpg', 'png', 'webp'];
/** File kinds of a client list (spec §6.2). */
export const CLIENT_LIST_KINDS: FileKind[] = ['xlsx', 'xls', 'csv', 'docx'];
/** File kinds of a patient import (spec §8.1). */
export const PATIENT_IMPORT_KINDS: FileKind[] = ['xlsx', 'xls', 'csv'];

const MAX_NAME_LENGTH = 200;

/**
 * multipart/form-data in memory, at most one file per field, 15 MB per file; UTF-8 file names
 * (multer's default would decode them as latin1). At most UPLOAD_LIMITS.CONCURRENT uploads are received at once.
 */
export const uploadInterceptor = (fields: { name: string; maxCount: 1 }[]): Type<NestInterceptor> => {
  const Multer = FileFieldsInterceptor(fields, {
    limits: { fileSize: MAX_UPLOAD_BYTES, files: fields.length, fields: 30, fieldSize: 64 * 1024, parts: fields.length + 30 },
    defParamCharset: 'utf8',
  });
  @Injectable()
  class LimitedUploadInterceptor implements NestInterceptor {
    private readonly multer = new Multer();

    async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
      if (uploadsInFlight >= UPLOAD_LIMITS.CONCURRENT) throw parserBusy();
      uploadsInFlight++;
      // the buffered file lives until the request is answered (or its connection is gone)
      let held = true;
      const release = (): void => {
        if (!held) return;
        held = false;
        uploadsInFlight--;
      };
      const res = context.switchToHttp().getResponse<Response>();
      res.once('finish', release);
      res.once('close', release);
      return this.multer.intercept(context, next);
    }
  }
  return mixin(LimitedUploadInterceptor);
};

/** The single file of a multipart field, if sent. */
export const fileOf = (files: UploadedFileMap | undefined, field: string): Express.Multer.File | undefined => files?.[field]?.[0];

/**
 * The extension must be one of `allowed`, the declared MIME must belong to that kind (or be the generic
 * octet-stream some browsers send) and the first bytes must match the format; otherwise 400. Returns the kind.
 */
export const assertFileType = (file: Express.Multer.File, allowed: FileKind[]): FileKind => {
  const allowedText = allowed.join(', ');
  const ext = extname(file.originalname ?? '').slice(1).toLowerCase();
  const kind = allowed.find((k) => RULES[k].extensions.includes(ext));
  if (!kind) throw new BadRequestException(`Fayl turi ruxsat etilmagan. Ruxsat etilgan turlar: ${allowedText}`);
  if (!file.buffer?.length) throw new BadRequestException('Fayl bo‘sh');
  const mime = (file.mimetype ?? '').split(';')[0].trim().toLowerCase();
  if (mime && mime !== 'application/octet-stream' && !RULES[kind].mimes.includes(mime)) {
    throw new BadRequestException(`Fayl turi (${mime}) .${ext} kengaytmasiga mos emas`);
  }
  if (!RULES[kind].signature(file.buffer)) throw new BadRequestException(`Fayl mazmuni .${ext} formatiga mos emas`);
  return kind;
};

/** Canonical MIME stored with the file and sent back on download. */
export const mimeOf = (kind: FileKind): string => RULES[kind].mime;

/**
 * Base name without path parts, control characters or bidi controls (U+202A–202E, U+2066–2069: "invoice\u202Efdp.exe"
 * would show as "invoiceexe.pdf"), at most 200 characters (the extension is kept).
 */
export const uploadedName = (file: Express.Multer.File): string => {
  const base =
    (file.originalname ?? '')
      .split(/[\\/]/)
      .pop()!
      .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
      .trim() || 'file';
  if (base.length <= MAX_NAME_LENGTH) return base;
  const ext = extname(base).slice(0, 20);
  return base.slice(0, MAX_NAME_LENGTH - ext.length) + ext;
};
