/**
 * Our own CSV reader (SheetJS is not used for CSV): parsing IS the guard, so no pre-scan can disagree with the parser.
 * RFC 4180 style — a quote is special only at the start of a field, `""` is a quote inside a quoted field, quoted
 * fields may hold delimiters and line breaks; LF, CRLF and CR-only line ends; a first line `sep=x` chooses the
 * delimiter, otherwise `,` `;` tab `|` is detected from the start of the file. Limits are enforced while reading.
 */
import { rowBudget, TABLE_LIMITS, TableParseError, tooComplex, tooManyRows } from './table-limits';

export const CSV_LIMITS = {
  /** Cells in one row: a value further right → FILE_TOO_COMPLEX; empty cells there (trailing delimiters) are dropped. */
  MAX_CELLS_PER_ROW: TABLE_LIMITS.MAX_COLUMNS,
  /** Cells of the kept (non-empty) records of the file; blank lines do not count. */
  MAX_CELLS: TABLE_LIMITS.MAX_CELLS,
  /** Characters of one field. */
  MAX_FIELD_LENGTH: 10_000,
  /** How much of the file the delimiter is guessed from. */
  SNIFF_CHARS: 4096,
} as const;

/** Kept for compatibility with the earlier guard API. */
export const MAX_DELIMITERS_PER_LINE = CSV_LIMITS.MAX_CELLS_PER_ROW;

const QUOTE = 34;
const LF = 10;
const CR = 13;
const CANDIDATES = [',', ';', '\t', '|'];
const SEP_LINE = /^sep=(.)(?:\r\n|\r|\n|$)/i;

export interface CsvRecord {
  cells: string[];
  /** 1-based record number (a quoted line break does not start a new record). */
  sourceRow: number;
}

/** The delimiter occurring most often (outside quoted fields) in the first characters; `,` when none. */
const sniffDelimiter = (text: string, from: number): string => {
  const end = Math.min(text.length, from + CSV_LIMITS.SNIFF_CHARS);
  const counts = new Map<string, number>(CANDIDATES.map((c) => [c, 0]));
  let quoted = false;
  let fieldStart = true;
  for (let i = from; i < end; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') i++;
        else quoted = false;
      }
      continue;
    }
    if (ch === '"' && fieldStart) {
      quoted = true;
      fieldStart = false;
      continue;
    }
    if (counts.has(ch)) {
      counts.set(ch, counts.get(ch)! + 1);
      fieldStart = true;
    } else if (ch === '\n' || ch === '\r') {
      fieldStart = true;
    } else {
      fieldStart = false;
    }
  }
  let best = ',';
  for (const c of CANDIDATES) if (counts.get(c)! > counts.get(best)!) best = c;
  return best;
};

/**
 * Parses CSV text into records. Throws TOO_MANY_ROWS (more than `maxRows` + header allowance non-empty records) and
 * FILE_TOO_COMPLEX (a value beyond the 200th cell of a row, more than 1 000 000 cells in kept records, a field longer
 * than 10 000 characters — this one names the record it starts in, the usual cause being a quote that is never
 * closed). Empty cells beyond the 200th (Excel writes trailing delimiters up to its used range) are dropped.
 */
export const parseCsv = (text: string, maxRows: number): CsvRecord[] => {
  let start = 0;
  let delimiter: string;
  const sep = SEP_LINE.exec(text.slice(0, 8));
  if (sep) {
    delimiter = sep[1];
    start = sep[0].length;
  } else {
    delimiter = sniffDelimiter(text, 0);
  }
  const delim = delimiter.charCodeAt(0);
  const budget = rowBudget(maxRows);
  const records: CsvRecord[] = [];
  let cells: string[] = [];
  let field = '';
  let fieldLength = 0;
  let recordNo = 0;
  let nonEmpty = 0;
  let totalCells = 0;
  let quoted = false;
  let atFieldStart = true;

  /** Beyond MAX_CELLS_PER_ROW only empty cells are allowed, and they are dropped (never stored or counted). */
  const pushField = (): void => {
    if (cells.length < CSV_LIMITS.MAX_CELLS_PER_ROW) cells.push(field);
    else if (field.trim() !== '') throw tooComplex(`bir qatorda ${CSV_LIMITS.MAX_CELLS_PER_ROW} tadan ortiq katak`);
    field = '';
    fieldLength = 0;
    atFieldStart = true;
  };
  const pushRecord = (): void => {
    pushField();
    recordNo++;
    if (cells.some((c) => c.trim() !== '')) {
      if (++nonEmpty > budget) throw new TableParseError(tooManyRows(maxRows));
      totalCells += cells.length;
      if (totalCells > CSV_LIMITS.MAX_CELLS) throw tooComplex(`${CSV_LIMITS.MAX_CELLS} tadan ortiq katak`);
      records.push({ cells, sourceRow: recordNo });
    }
    cells = [];
  };
  /** Appends text[from, to) to the field — the length limit is checked before anything is copied. */
  const append = (from: number, to: number): void => {
    fieldLength += to - from;
    if (fieldLength > CSV_LIMITS.MAX_FIELD_LENGTH) {
      // the record the field is in (a quoted line break does not start a new one) — where an unclosed quote begins
      const row = recordNo + 1;
      throw tooComplex(`${row}-qatorda ${CSV_LIMITS.MAX_FIELD_LENGTH} belgidan uzun katak — qo‘shtirnoq yopilmagan bo‘lishi mumkin`, row);
    }
    field += text.slice(from, to);
  };

  let i = start;
  const n = text.length;
  while (i < n) {
    const code = text.charCodeAt(i);
    if (quoted) {
      if (code === QUOTE) {
        if (text.charCodeAt(i + 1) === QUOTE) {
          append(i, i + 1); // `""` → one quote
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      // copy the run up to the next quote at once
      const next = text.indexOf('"', i);
      const end = next < 0 ? n : next;
      append(i, end);
      i = end;
      continue;
    }
    if (code === QUOTE && atFieldStart) {
      quoted = true;
      atFieldStart = false;
      i++;
      continue;
    }
    if (code === delim) {
      pushField();
      i++;
      continue;
    }
    if (code === LF || code === CR) {
      pushRecord();
      i += code === CR && text.charCodeAt(i + 1) === LF ? 2 : 1;
      continue;
    }
    // plain run up to the next delimiter / line end
    let j = i + 1;
    while (j < n) {
      const c = text.charCodeAt(j);
      if (c === delim || c === LF || c === CR) break;
      j++;
    }
    append(i, j);
    atFieldStart = false;
    i = j;
  }
  // last record without a trailing line break (an unterminated quoted field ends here too)
  if (field !== '' || cells.length || quoted) pushRecord();
  return records;
};
