import { BadRequestException } from '@nestjs/common';
import { columnLabels, dataRows, selectPersonTables } from './column-detector';
import { isPersonDraft, PersonDraft, toPersonDraft } from './person-normalizer';
import { rowBudget, TABLE_LIMITS, tooManyRows } from './table-limits';
import { readTables, ReadTableOptions } from './table-reader';

/** At most this many row errors are returned (spec §6.2, §8.1). */
export const MAX_IMPORT_ERRORS = 50;

export interface PersonTable {
  /** Non-empty data rows below the header(s) of the list tables (= drafts + skipped). */
  total: number;
  drafts: PersonDraft[];
  /** Spreadsheet row number of each draft (same order as `drafts`). */
  draftRows: number[];
  skipped: number;
  columns: Record<string, string>;
  /** Skipped rows and left-out Word tables, by row; at most MAX_IMPORT_ERRORS. */
  errors: { row: number; message: string }[];
}

/**
 * Uploaded list → person drafts: table reader + column detection + row mapping; bad rows are skipped with an error.
 * A Word document may hold the list in several tables (one per department, headers worded differently): each list
 * table is mapped with its own columns; a table without a person header is left out and named in `errors`.
 */
export const readPersonTable = async (data: Buffer, filename: string, options: ReadTableOptions = {}): Promise<PersonTable> => {
  const maxRows = options.maxRows ?? TABLE_LIMITS.MAX_ROWS;
  const { used, ignored } = selectPersonTables(await readTables(data, filename, options));
  // a list split over several tables obeys the row budget of one file
  if (used.reduce((sum, t) => sum + t.rows.length, 0) > rowBudget(maxRows)) throw new BadRequestException(tooManyRows(maxRows));

  const drafts: PersonDraft[] = [];
  const draftRows: number[] = [];
  const rowErrors: PersonTable['errors'] = [];
  const columns: Record<string, string> = {};
  let total = 0;
  let skipped = 0;
  for (const { rows, detected } of used) {
    const body = dataRows(rows, detected);
    total += body.length;
    for (const [field, label] of Object.entries(columnLabels(rows, detected))) columns[field] ??= label;
    body.forEach((row, index) => {
      const draft = toPersonDraft(row, detected.columns);
      const rowNumber = row.sourceRow ?? detected.headerIndex + 2 + index;
      if (isPersonDraft(draft)) {
        drafts.push(draft);
        draftRows.push(rowNumber);
        return;
      }
      skipped++;
      if (rowErrors.length < MAX_IMPORT_ERRORS) rowErrors.push({ row: rowNumber, message: draft.error });
    });
  }
  const leftOut = ignored.map((t) => ({
    row: t.rows[0]?.sourceRow ?? 0,
    message: `${t.number}-jadval (${t.rows.length} qator) o‘tkazib yuborildi — unda F.I.O ustuni sarlavhasi topilmadi`,
  }));
  const errors = [...leftOut, ...rowErrors].sort((a, b) => a.row - b.row).slice(0, MAX_IMPORT_ERRORS);
  return { total, drafts, draftRows, skipped, columns, errors };
};
