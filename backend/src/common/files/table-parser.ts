/**
 * Spreadsheet / Word table parsing. Runs inside the table-reader worker (no Nest imports here): an untrusted file
 * can cost a lot of memory and CPU, so it never runs on the API's event loop (see table-reader.ts). Every cell text
 * passes the file's `textBudget` before the tables are posted back (shared strings must not multiply in the copy).
 */
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { parseCsv } from './csv-parser';
import { rowBudget, TABLE_LIMITS, TableParseError, textBudget, tooComplex, tooManyRows, UNREADABLE } from './table-limits';
import { normalizeZip } from './zip-normalizer';

export { FILE_TOO_COMPLEX, rowBudget, TABLE_LIMITS, TableParseError, tooManyRows, UNREADABLE } from './table-limits';

/** One table of the file: non-empty rows (padded to the same width) and their 1-based row numbers. */
export interface ParsedTable {
  rows: string[][];
  sourceRows: number[];
  /** Sheet name (spreadsheets read with `allSheets`). */
  name?: string;
}

/** Most sheets read from one workbook with `allSheets` (the lab workbooks have 12–14). */
export const MAX_SHEETS = 40;

export type TableFormat = 'xlsx' | 'xls' | 'csv' | 'docx';

/** Every cell text goes through here: NUL characters are dropped (PostgreSQL text cannot hold 0x00), whitespace collapsed. */
const cleanText = (text: string): string => text.replace(/\u0000/g, '').replace(/\s+/g, ' ').trim();
const OLE2 = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/** Drops empty rows, pads to one width; more rows or cells than allowed → error (nothing is cut silently). */
const finish = (rows: { cells: string[]; sourceRow: number }[], maxRows: number): ParsedTable => {
  const nonEmpty = rows.filter((r) => r.cells.some(Boolean));
  if (nonEmpty.length > rowBudget(maxRows)) throw new TableParseError(tooManyRows(maxRows));
  const width = Math.max(0, ...nonEmpty.map((r) => r.cells.length));
  if (nonEmpty.length * width > TABLE_LIMITS.MAX_CELLS) throw tooComplex(`${TABLE_LIMITS.MAX_CELLS} tadan ortiq katak`);
  return {
    rows: nonEmpty.map(({ cells }) => Array.from({ length: width }, (_, i) => cells[i] ?? '')),
    sourceRows: nonEmpty.map((r) => r.sourceRow),
  };
};

const isoDay = (y: number, m: number, d: number): string => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Text of a SheetJS cell: date-formatted numbers → YYYY-MM-DD, numbers without exponent (phones), the rest as text. */
const cellText = (cell: XLSX.CellObject | undefined): string => {
  if (!cell || cell.v === undefined || cell.v === null || cell.t === 'e' || cell.t === 'z') return '';
  if (cell.t === 'n' && typeof cell.v === 'number') {
    if (cell.z !== undefined && XLSX.SSF.is_date(String(cell.z))) {
      const parsed = XLSX.SSF.parse_date_code(cell.v);
      if (parsed && parsed.y >= 1) return isoDay(parsed.y, parsed.m, parsed.d);
    }
    return Number.isInteger(cell.v) ? cell.v.toFixed(0) : String(cell.v);
  }
  if (cell.v instanceof Date) return cell.v.toISOString().slice(0, 10);
  return cleanText(String(cell.v));
};

/** UTF-8 (BOM stripped); a file that is not valid UTF-8 is read as Windows-1251 (Excel "CSV" in ru/uz locales). */
export const decodeText = (data: Uint8Array): string => {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    text = new TextDecoder('windows-1251').decode(data);
  }
  return text.replace(/^﻿/, '');
};

/**
 * How far down SheetJS reads a sheet (by row position): twice the row budget, so empty rows, formatted empty cells and
 * `""` formula results below the list neither count nor cut the list.
 */
const positionCap = (maxRows: number): number => rowBudget(maxRows) * 2 + 100;

/**
 * First sheet (dense: rows of stored cells, in order). Only cells with text count: more non-empty rows than the
 * budget → 400; text in the last row SheetJS read means the sheet may go on beyond it → 400 as well (never a silent
 * cut). Excel's declared used range is not trusted.
 */
const sheetTable = (book: XLSX.WorkBook, maxRows: number, sheetName = book.SheetNames[0], take = textBudget()): ParsedTable => {
  const sheet = sheetName !== undefined ? (book.Sheets[sheetName] as XLSX.DenseWorkSheet | undefined) : undefined;
  if (!sheet) return { rows: [], sourceRows: [] };
  const data = sheet['!data'] ?? [];
  const lastReadRow = positionCap(maxRows) - 1;
  const rows: { cells: string[]; sourceRow: number }[] = [];
  let cells = 0;
  for (let r = 0; r < data.length; r++) {
    const stored = data[r];
    if (!stored) continue;
    let row: string[] | null = null;
    for (let c = 0; c < Math.min(stored.length, TABLE_LIMITS.MAX_COLUMNS); c++) {
      const text = cellText(stored[c]);
      if (!text) continue;
      if (r >= lastReadRow) throw new TableParseError(tooManyRows(maxRows));
      if (++cells > TABLE_LIMITS.MAX_CELLS) throw tooComplex(`${TABLE_LIMITS.MAX_CELLS} tadan ortiq katak`);
      (row ??= [])[c] = take(text, r + 1);
    }
    if (!row) continue;
    if (rows.length >= rowBudget(maxRows)) throw new TableParseError(tooManyRows(maxRows));
    rows.push({ cells: Array.from(row, (v) => v ?? ''), sourceRow: r + 1 });
  }
  return finish(rows, maxRows);
};

/** Only the first sheet is parsed (`sheets: 0`) unless `allSheets`, into dense row arrays (less memory than one key per cell). */
const readBook = (input: Buffer, maxRows: number, allSheets = false): XLSX.WorkBook => {
  try {
    return XLSX.read(input, {
      type: 'buffer',
      cellNF: true,
      cellDates: false,
      cellFormula: false,
      cellHTML: false,
      sheetRows: positionCap(maxRows),
      ...(allSheets ? {} : { sheets: 0 }),
      dense: true,
    });
  } catch {
    throw new TableParseError(UNREADABLE);
  }
};

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const decodeEntities = (html: string): string =>
  cleanText(
    html
      .replace(/<[^>]+>/g, ' ')
      .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (m, e: string) => {
        if (ENTITIES[e.toLowerCase()] !== undefined) return ENTITIES[e.toLowerCase()];
        if (e[0] !== '#') return m;
        const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
      }),
  );

const spanOf = (attrs: string, name: string): number => {
  const m = new RegExp(`${name}="(\\d+)"`).exec(attrs);
  return Math.min(Math.max(m ? Number(m[1]) : 1, 1), TABLE_LIMITS.MAX_COLUMNS);
};

interface HtmlCell {
  parts: string[];
  colspan: number;
  rowspan: number;
}

const TABLE_TAG = /(<\/?(?:table|tr|td|th)\b[^>]*>)/i;

/**
 * Every table of mammoth's HTML, each on its own (a nested table is a separate table, its text does not leak into the
 * outer cell). colspan / rowspan cells are padded so the columns stay aligned. Row numbers run through the document.
 */
export const htmlTables = (html: string, maxRows: number, take = textBudget()): ParsedTable[] => {
  const tables: HtmlCell[][][] = [];
  const stack: { rows: HtmlCell[][]; row: HtmlCell[] | null; cell: HtmlCell | null }[] = [];
  let totalRows = 0;
  for (const part of html.split(TABLE_TAG)) {
    const top = stack[stack.length - 1];
    const tag = /^<(\/?)(table|tr|td|th)\b([^>]*)>$/i.exec(part);
    if (!tag) {
      if (top?.cell) top.cell.parts.push(part);
      continue;
    }
    const [, close, name, attrs] = tag;
    const lower = name.toLowerCase();
    if (lower === 'table') {
      if (close) stack.pop();
      else {
        if (tables.length >= TABLE_LIMITS.MAX_DOCX_TABLES) throw tooComplex(`${TABLE_LIMITS.MAX_DOCX_TABLES} tadan ortiq jadval`);
        const rows: HtmlCell[][] = [];
        tables.push(rows);
        stack.push({ rows, row: null, cell: null });
      }
    } else if (!top) {
      continue;
    } else if (lower === 'tr') {
      if (close) top.row = null;
      else {
        if (++totalRows > rowBudget(maxRows) * 2) throw new TableParseError(tooManyRows(maxRows));
        top.row = [];
        top.rows.push(top.row);
      }
    } else if (close) {
      top.cell = null;
    } else if (top.row) {
      top.cell = { parts: [], colspan: spanOf(attrs, 'colspan'), rowspan: spanOf(attrs, 'rowspan') };
      top.row.push(top.cell);
    }
  }

  let rowNumber = 0;
  return tables.map((htmlRows) => {
    /** covered[c] = how many more rows column c is covered by a rowspan from above */
    const covered: number[] = [];
    const rows = htmlRows.map((htmlCells) => {
      const sourceRow = ++rowNumber;
      const cells: string[] = [];
      let col = 0;
      const skipCovered = (): void => {
        while ((covered[col] ?? 0) > 0) {
          covered[col]--;
          cells.push('');
          col++;
        }
      };
      for (const cell of htmlCells) {
        skipCovered();
        for (let k = 0; k < cell.colspan && col < TABLE_LIMITS.MAX_COLUMNS; k++, col++) {
          cells.push(k === 0 ? take(decodeEntities(cell.parts.join(' ')), sourceRow) : '');
          if (cell.rowspan > 1) covered[col] = cell.rowspan - 1;
        }
      }
      skipCovered();
      for (let c = col; c < covered.length; c++) if ((covered[c] ?? 0) > 0) covered[c]--;
      return { cells, sourceRow };
    });
    return finish(rows, maxRows);
  });
};

const docxTables = async (data: Buffer, maxRows: number): Promise<ParsedTable[]> => {
  const archive = normalizeZip(data);
  let html: string;
  try {
    // Images are not decoded at all; linked external files are never opened.
    const result = await mammoth.convertToHtml(
      { buffer: archive },
      { externalFileAccess: false, convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' })) },
    );
    html = result.value;
  } catch {
    throw new TableParseError('Word faylni o‘qib bo‘lmadi');
  }
  const tables = htmlTables(html, maxRows).filter((t) => t.rows.length);
  if (!tables.length) throw new TableParseError('Word faylda jadval topilmadi');
  const cells = tables.reduce((sum, t) => sum + t.rows.length * (t.rows[0]?.length ?? 0), 0);
  if (cells > TABLE_LIMITS.MAX_CELLS) throw tooComplex(`${TABLE_LIMITS.MAX_CELLS} tadan ortiq katak`);
  return tables;
};

/**
 * Parses the file into tables (one for a spreadsheet / CSV, every table of a Word document). Archives are rebuilt from
 * their verified entries first; a CSV is decoded and read by our own bounded parser (csv-parser.ts) — not SheetJS.
 */
/** Every sheet of a workbook, named; one text budget for the whole file. */
const allSheetTables = (book: XLSX.WorkBook, maxRows: number): ParsedTable[] => {
  if (book.SheetNames.length > MAX_SHEETS) throw tooComplex(`${MAX_SHEETS} tadan ortiq varaq`);
  const take = textBudget();
  return book.SheetNames.map((name) => ({ ...sheetTable(book, maxRows, name, take), name }));
};

export const parseTables = async (data: Buffer, format: TableFormat, maxRows: number, allSheets = false): Promise<ParsedTable[]> => {
  switch (format) {
    case 'docx':
      return docxTables(data, maxRows);
    case 'xlsx': {
      const book = readBook(normalizeZip(data), maxRows, allSheets);
      return allSheets ? allSheetTables(book, maxRows) : [sheetTable(book, maxRows)];
    }
    case 'xls': {
      // only a real Word/Excel 97–2003 compound file (a zip or text renamed to .xls never reaches SheetJS)
      if (!OLE2.every((byte, i) => data[i] === byte)) throw new TableParseError(UNREADABLE);
      const book = readBook(data, maxRows, allSheets);
      return allSheets ? allSheetTables(book, maxRows) : [sheetTable(book, maxRows)];
    }
    case 'csv': {
      const records = parseCsv(decodeText(data), maxRows);
      const take = textBudget();
      return [finish(records.map((r) => ({ cells: r.cells.map((c) => take(cleanText(c), r.sourceRow)), sourceRow: r.sourceRow })), maxRows)];
    }
  }
};
