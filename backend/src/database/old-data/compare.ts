import { DatabaseSnapshot, GROWING_TABLES } from './snapshot';

/**
 * Migrations that ran on the old server but have no file any more, and why that is safe.
 * Anything else unknown stops the move: it may have added data this application does not know about.
 */
export const RETIRED_MIGRATIONS: Record<string, string> = {
  PaymentValidUntil1793001000000: 'added payments.valid_until, which DropPaymentValidUntil1793001100000 removes again',
};

/** Old permission code → the code of the same right here (entering a forgotten payment for an earlier day). */
export const RENAMED_PERMISSIONS: Record<string, string> = { PAYMENT_BACKDATE: 'PAYMENTS_BACKDATE' };

export const unknownMigrations = (applied: string[], inCode: string[]): string[] =>
  applied.filter((name) => !inCode.includes(name) && !(name in RETIRED_MIGRATIONS));

/** Problems found between the restored old database and the same database after the migrations. Empty = nothing was lost. */
export const compareSnapshots = (before: DatabaseSnapshot, after: DatabaseSnapshot): string[] => {
  const problems: string[] = [];
  for (const [table, old] of Object.entries(before.tables)) {
    const now = after.tables[table];
    if (!now) {
      if (old.rows) problems.push(`table ${table} is gone (it had ${old.rows} rows)`);
      continue;
    }
    if (GROWING_TABLES.includes(table)) {
      const kept = new Set(after.grownRows[table]);
      const lost = before.grownRows[table].filter((row) => !kept.has(row)).length;
      if (lost) problems.push(`table ${table}: ${lost} old rows are gone or changed`);
      continue;
    }
    if (now.rows !== old.rows) {
      problems.push(`table ${table}: ${old.rows} rows before, ${now.rows} after`);
      continue;
    }
    for (const [column, hash] of Object.entries(old.columns)) {
      if (!(column in now.columns)) {
        if (old.filled[column]) problems.push(`column ${table}.${column} is gone (${old.filled[column]} rows had a value)`);
      } else if (now.columns[column] !== hash) {
        problems.push(`column ${table}.${column}: some values changed`);
      }
    }
  }
  for (const [name, value] of Object.entries(before.sequences)) {
    // Going forward is harmless (the migration journal has a sequence too); going back would issue used numbers again
    const kept = value === 'unused' ? name in after.sequences : BigInt(after.sequences[name]?.replace(/\D/g, '') || 0) >= BigInt(value);
    if (!kept) problems.push(`sequence ${name}: ${value} before, ${after.sequences[name] ?? 'gone'} after`);
  }
  for (const key of new Set([...Object.keys(before.figures), ...Object.keys(after.figures)])) {
    if (before.figures[key] !== after.figures[key]) {
      problems.push(`${key}: ${before.figures[key] ?? 'none'} before, ${after.figures[key] ?? 'none'} after`);
    }
  }
  return problems;
};

/** The moved database against a freshly created one. `missing` breaks the application; `extra` is data it will not show. */
export const compareSchemas = (moved: string[], fresh: string[]): { missing: string[]; extra: string[] } => ({
  missing: fresh.filter((line) => !moved.includes(line)),
  extra: moved.filter((line) => !fresh.includes(line)),
});
