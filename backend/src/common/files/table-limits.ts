/** Limits and user-facing errors of table parsing (shared by the worker-side modules; no Nest imports). */

/** A user-facing parse error (becomes 400 with this message; `code` when set; `row` = 1-based row of the file it is about). */
export class TableParseError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly row?: number,
  ) {
    super(message);
  }
}

export const TABLE_LIMITS = {
  /** Default cap of non-empty data rows read from one file. */
  MAX_ROWS: 20_000,
  /** Rows allowed above the data (titles, notes, the header) on top of `maxRows`. */
  HEADER_ALLOWANCE: 20,
  MAX_COLUMNS: 200,
  /** Cells of one file (rows × columns), any format. */
  MAX_CELLS: 1_000_000,
  MAX_DOCX_TABLES: 100,
  /** Characters of one cell (after whitespace is collapsed): longer → FILE_TOO_COMPLEX naming the row. */
  MAX_CELL_CHARS: 2_000,
  /**
   * Characters of all cell texts of the file together. A shared string (xlsx/xls SST) is ONE string inside the worker
   * however many cells use it, but `postMessage` copies it once per cell: without this budget a 224 KB xlsx (one
   * 20 000-character string in 20 000 cells) became 400 M characters on the API's heap. 16 M characters ≤ 32 MB.
   */
  MAX_TEXT_CHARS: 16_000_000,
} as const;

export const FILE_TOO_COMPLEX = 'FILE_TOO_COMPLEX';
export const UNREADABLE = 'Jadval faylini o‘qib bo‘lmadi (xlsx, xls, csv yoki docx bo‘lsin)';
export const tooManyRows = (maxRows: number): string => `Jadvalda ${maxRows} tadan ortiq qator bor`;
export const tooComplex = (detail: string, row?: number): TableParseError =>
  new TableParseError(`Fayl juda murakkab (${detail}) — ro‘yxatni soddalashtiring yoki bir necha faylga bo‘lib yuklang`, FILE_TOO_COMPLEX, row);

/** Total row budget for a file whose data may have `maxRows` rows. */
export const rowBudget = (maxRows: number): number => maxRows + TABLE_LIMITS.HEADER_ALLOWANCE;

/**
 * Counts the cell texts of one file as they are read (inside the worker, before anything is posted back): a cell over
 * MAX_CELL_CHARS or a file over MAX_TEXT_CHARS in total → FILE_TOO_COMPLEX. Returns the text.
 */
export const textBudget = (): ((text: string, row: number) => string) => {
  let total = 0;
  return (text, row) => {
    if (text.length > TABLE_LIMITS.MAX_CELL_CHARS) throw tooComplex(`${row}-qatorda ${TABLE_LIMITS.MAX_CELL_CHARS} belgidan uzun katak`, row);
    total += text.length;
    if (total > TABLE_LIMITS.MAX_TEXT_CHARS) throw tooComplex(`jadvaldagi matn ${TABLE_LIMITS.MAX_TEXT_CHARS} belgidan ko‘p`);
    return text;
  };
};
