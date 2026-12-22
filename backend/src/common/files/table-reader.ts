import { BadRequestException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { existsSync } from 'fs';
import { extname, join } from 'path';
import { Worker } from 'worker_threads';
import { selectPersonTables } from './column-detector';
import { FILE_TOO_COMPLEX, TABLE_LIMITS, TableParseError, UNREADABLE } from './table-limits';
import type { TableFormat } from './table-parser';
import type { ParseReply, ParseRequest } from './table-reader.worker';

export { TABLE_LIMITS } from './table-limits';

/** A row of cell texts; `sourceRow` is its 1-based row number in the file (empty rows are not returned). */
export type TableRow = string[] & { readonly sourceRow?: number };

export interface ReadTableOptions {
  /** Data rows allowed (default 20 000); more → 400 before the whole file is parsed. */
  maxRows?: number;
  /** Parse time limit (default 20 s). */
  timeoutMs?: number;
}

/** `.doc` (Word 97–2003) cannot be read — the user is asked to re-save the list. */
export const DOC_NOT_SUPPORTED = 'Eski .doc formati qo‘llanmaydi. Faylni .docx yoki Excel ko‘rinishida saqlang';

export const PARSER_BUSY = 'PARSER_BUSY';

/**
 * Parser workers: a heap cap and a time limit each; one runs at a time, at most 4 wait (each up to 30 s) — beyond
 * that the upload is refused with 503 PARSER_BUSY instead of piling up memory.
 *
 * Memory budget of the backend container (`docker-compose.prod.yml` limit 1 GB):
 *   API process (Nest, TypeORM, socket.io, Redis)                                   ≈ 200 MB
 * + uploads held in memory: UPLOAD_LIMITS.CONCURRENT 2 × MAX_UPLOAD_BYTES 15 MB    =  30 MB  (upload.ts)
 * + PARALLEL 1 worker × (file copy 15 MB + old heap 256 + young 32 + isolate ≈ 30) ≈ 333 MB
 * + its reply: ≤ TABLE_LIMITS.MAX_TEXT_CHARS 16 M chars ≤ 32 MB, in the worker and again on the API heap = 64 MB
 *                                                                                  ≈ 630 MB ≤ 1 GB (rest: requests, PDFs)
 * Raising PARALLEL, the heap cap, CONCURRENT or MAX_TEXT_CHARS must keep this sum under the container limit.
 */
export const PARSER_LIMITS = {
  RESOURCE: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 },
  TIMEOUT_MS: 20_000,
  PARALLEL: 1,
  QUEUE: 4,
  QUEUE_WAIT_MS: 30_000,
} as const;

const TOO_COMPLEX_MESSAGE = 'Faylni o‘qish juda ko‘p xotira yoki vaqt talab qildi — ro‘yxatni soddalashtiring yoki bir necha faylga bo‘lib yuklang';
/** 503 PARSER_BUSY: the parser queue (here) or the uploads being received (upload.ts) are full. */
export const parserBusy = (): ServiceUnavailableException =>
  new ServiceUnavailableException({ code: PARSER_BUSY, message: 'Hozir boshqa fayllar o‘qilmoqda — birozdan so‘ng qayta urinib ko‘ring' });

let running = 0;
const waiting: { resolve: () => void; timer: NodeJS.Timeout }[] = [];

const acquire = async (): Promise<void> => {
  if (running < PARSER_LIMITS.PARALLEL) {
    running++;
    return;
  }
  if (waiting.length >= PARSER_LIMITS.QUEUE) throw parserBusy();
  await new Promise<void>((resolve, reject) => {
    const entry = {
      resolve: () => {
        clearTimeout(entry.timer);
        resolve();
      },
      timer: setTimeout(() => {
        waiting.splice(waiting.indexOf(entry), 1);
        reject(parserBusy());
      }, PARSER_LIMITS.QUEUE_WAIT_MS),
    };
    waiting.push(entry);
  });
  // the releasing request handed its slot over: `running` stays the same
};

const release = (): void => {
  const next = waiting.shift();
  if (next) next.resolve();
  else running--;
};

const withSlot = async <T>(fn: () => Promise<T>): Promise<T> => {
  await acquire();
  try {
    return await fn();
  } finally {
    release();
  }
};

/** Compiled build: the .js next to this file; ts-node / ts-jest: the .ts source through ts-node (transpile only). */
const workerEntry = (): { filename: string; eval: boolean } => {
  const compiled = join(__dirname, 'table-reader.worker.js');
  if (existsSync(compiled)) return { filename: compiled, eval: false };
  const source = join(__dirname, 'table-reader.worker.ts');
  return { filename: `require('ts-node/register/transpile-only');\nrequire(${JSON.stringify(source)});`, eval: true };
};

const tooComplex = (): BadRequestException => new BadRequestException({ code: FILE_TOO_COMPLEX, message: TOO_COMPLEX_MESSAGE });
const logger = new Logger('TableReader');

const runParser = (request: ParseRequest, timeoutMs: number): Promise<ParseReply> =>
  new Promise<ParseReply>((resolve, reject) => {
    const entry = workerEntry();
    // execArgv: [] — never inherit the parent's --require hooks (ts-node-dev's hook compiles over IPC, which a worker
    // thread cannot use, and would hang); the worker registers what it needs itself
    const worker = new Worker(entry.filename, { eval: entry.eval, workerData: request, resourceLimits: PARSER_LIMITS.RESOURCE, execArgv: [] });
    let settled = false;
    const settle = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
      void worker.terminate();
    };
    const fail = (reason: string): void =>
      settle(() => {
        logger.warn(`table parser stopped (${request.format}, ${request.data.length} bytes): ${reason}`);
        reject(tooComplex());
      });
    const timer = setTimeout(() => fail(`no answer in ${timeoutMs} ms`), timeoutMs);
    worker.once('message', (reply: ParseReply) => settle(() => resolve(reply)));
    // out of memory (ERR_WORKER_OUT_OF_MEMORY), a crash, or an exit without an answer
    worker.once('error', (error: Error & { code?: string }) => fail(`${error.code ?? error.name}: ${error.message}`));
    worker.once('exit', (code) => fail(`exit ${code}`));
  });

/** `details.row`: the 1-based row of the file the error is about (shown to the user next to the translated message). */
const asHttp = (error: TableParseError): BadRequestException =>
  error.code
    ? new BadRequestException({ code: error.code, message: error.message, ...(error.row ? { details: { row: error.row } } : {}) })
    : new BadRequestException(error.message);

const FORMATS: Record<string, TableFormat> = { xlsx: 'xlsx', xls: 'xls', csv: 'csv', docx: 'docx' };

/**
 * Reads an uploaded file as tables of cell texts: .xlsx/.xls — the first sheet (SheetJS), .csv — our parser, .docx —
 * every non-empty table in document order (mammoth). Fully empty rows are dropped. Nothing in the file is executed (no
 * formulas, macros or links). Everything — archive normalization, CSV decoding, parsing, the cell text budget — runs in
 * a worker thread with a heap and time limit (exceeded → 400 FILE_TOO_COMPLEX), so a hostile file cannot stall or
 * crash the API.
 */
export const readTables = async (data: Buffer, filename: string, options: ReadTableOptions = {}): Promise<TableRow[][]> => {
  const ext = extname(filename).slice(1).toLowerCase();
  if (ext === 'doc') throw new BadRequestException(DOC_NOT_SUPPORTED);
  const format = FORMATS[ext];
  if (!format) throw new BadRequestException('Jadval fayli xlsx, xls, csv yoki docx bo‘lishi kerak');
  const maxRows = options.maxRows ?? TABLE_LIMITS.MAX_ROWS;
  const reply = await withSlot(() => runParser({ data, format, maxRows }, options.timeoutMs ?? PARSER_LIMITS.TIMEOUT_MS));
  if (!reply.ok) throw reply.message ? asHttp(new TableParseError(reply.message, reply.code, reply.row)) : new BadRequestException(UNREADABLE);
  const tables = reply.tables.filter((t) => t.rows.length);
  if (!tables.length) throw new BadRequestException('Jadvalda ma’lumot yo‘q');
  return tables.map((table) =>
    table.rows.map((cells, i) => {
      const row: TableRow = cells;
      // not enumerable: the row stays a plain list of cells for comparisons and JSON
      Object.defineProperty(row, 'sourceRow', { value: table.sourceRows[i], enumerable: false });
      return row;
    }),
  );
};

/**
 * The table holding the list: a spreadsheet's sheet, or the first Word table with a person header
 * (`readPersonTable` reads every list table of a Word document).
 */
/** A named sheet of a workbook (`readSheets`). */
export interface NamedSheet {
  name: string;
  rows: TableRow[];
}

/**
 * Every sheet of an .xlsx / .xls workbook, by name, with the same worker, limits and cell rules as `readTables`
 * (the limits apply to the whole file). Empty sheets are dropped.
 */
export const readSheets = async (data: Buffer, filename: string, options: ReadTableOptions = {}): Promise<NamedSheet[]> => {
  const ext = extname(filename).slice(1).toLowerCase();
  if (ext !== 'xlsx' && ext !== 'xls') throw new BadRequestException('Excel fayli (xlsx yoki xls) bo‘lishi kerak');
  const maxRows = options.maxRows ?? TABLE_LIMITS.MAX_ROWS;
  const reply = await withSlot(() => runParser({ data, format: ext, maxRows, allSheets: true }, options.timeoutMs ?? PARSER_LIMITS.TIMEOUT_MS));
  if (!reply.ok) throw reply.message ? asHttp(new TableParseError(reply.message, reply.code, reply.row)) : new BadRequestException(UNREADABLE);
  const sheets = reply.tables.filter((t) => t.rows.length);
  if (!sheets.length) throw new BadRequestException('Jadvalda ma’lumot yo‘q');
  return sheets.map((table) => ({
    name: table.name ?? '',
    rows: table.rows.map((cells, i) => {
      const row: TableRow = cells;
      Object.defineProperty(row, 'sourceRow', { value: table.sourceRows[i], enumerable: false });
      return row;
    }),
  }));
};

export const readTableRows = async (data: Buffer, filename: string, options: ReadTableOptions = {}): Promise<TableRow[]> => {
  const tables = await readTables(data, filename, options);
  return tables.length === 1 ? tables[0] : selectPersonTables(tables).used[0].rows;
};
