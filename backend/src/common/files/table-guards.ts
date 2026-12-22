/**
 * Checks of an untrusted table file that run before or while it is parsed (inside the parser worker): an archive is
 * normalized (zip-normalizer.ts); a CSV is read by our own bounded parser (csv-parser.ts), which is its own guard.
 */
import { parseCsv } from './csv-parser';
import { normalizeZip } from './zip-normalizer';

export { CSV_LIMITS } from './csv-parser';
export { ZIP_LIMITS } from './zip-normalizer';

/**
 * .xlsx / .docx: the archive must be readable by the strict reader within 500 entries and 40 MB of real (inflated)
 * content — the bytes are actually inflated, declared sizes are not trusted. Throws like the parser does.
 */
export const assertZipWithinLimits = (data: Buffer): void => {
  void normalizeZip(data);
};

/** CSV: the same limits the parser enforces (it runs the parser and discards the rows). */
export const assertCsvWithinLimits = (text: string, maxRows: number): void => {
  void parseCsv(text, maxRows);
};
