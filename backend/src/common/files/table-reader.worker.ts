/** Worker thread entry of `readTableRows`: parses one file and posts the tables (or a user-facing error) back. */
import { parentPort, workerData } from 'worker_threads';
import { parseTables, TableFormat, TableParseError } from './table-parser';

export interface ParseRequest {
  data: Uint8Array;
  format: TableFormat;
  maxRows: number;
  /** Spreadsheets: every sheet, named (default: the first sheet only). */
  allSheets?: boolean;
}

export type ParseReply =
  | { ok: true; tables: { rows: string[][]; sourceRows: number[]; name?: string }[] }
  | { ok: false; message: string | null; code?: string; row?: number };

const run = async (): Promise<ParseReply> => {
  const { data, format, maxRows, allSheets } = workerData as ParseRequest;
  try {
    return { ok: true, tables: await parseTables(Buffer.from(data.buffer, data.byteOffset, data.byteLength), format, maxRows, allSheets) };
  } catch (error) {
    return error instanceof TableParseError ? { ok: false, message: error.message, code: error.code, row: error.row } : { ok: false, message: null };
  }
};

void run().then((reply) => parentPort?.postMessage(reply));
