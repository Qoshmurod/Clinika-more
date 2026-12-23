import { DataSource } from 'typeorm';

/** What a table held at one moment: enough to prove that a migration kept every value, without keeping the values. */
export interface TableSnapshot {
  rows: number;
  /** Column → sum of hashes of (primary key, value). Equal sums mean every row still holds the same value. */
  columns: Record<string, string>;
  /** Column → how many rows have a value in it. */
  filled: Record<string, number>;
}

export interface DatabaseSnapshot {
  tables: Record<string, TableSnapshot>;
  /** Tables that migrations may add rows to: each old row as text, to check that none of them is lost. */
  grownRows: Record<string, string[]>;
  sequences: Record<string, string>;
  figures: Record<string, string>;
}

/** Migrations add rows here (new permissions for preset roles, their own journal); old rows must all stay. */
export const GROWING_TABLES = ['role_permissions', 'user_permissions', 'typeorm_migrations'];

/** Totals a person can compare with the reports of the old application. No names, phones or diagnoses. */
const FIGURES: Record<string, string> = {
  patients: `SELECT '' AS key, count(*)::text AS value FROM patients`,
  'staff accounts': `SELECT status::text AS key, count(*)::text AS value FROM users GROUP BY 1`,
  'payments (count)': `SELECT CASE WHEN deleted_at IS NULL THEN status::text ELSE 'deleted' END AS key, count(*)::text AS value FROM payments GROUP BY 1`,
  'payments (total amount)': `SELECT method::text AS key, sum(total_amount)::text AS value FROM payments WHERE deleted_at IS NULL GROUP BY 1`,
  'money received': `SELECT to_char(t.created_at, 'YYYY-MM') || ' ' || t.method AS key, sum(CASE t.type WHEN 'REFUND' THEN -t.amount ELSE t.amount END)::text AS value
    FROM payment_transactions t JOIN payments p ON p.id = t.payment_id WHERE p.deleted_at IS NULL GROUP BY 1`,
  'queue tickets': `SELECT status::text AS key, count(*)::text AS value FROM queue_tickets GROUP BY 1`,
  'doctor visits': `SELECT status::text AS key, count(*)::text AS value FROM visits GROUP BY 1`,
  'patient contracts (total amount)': `SELECT status::text AS key, sum(total_amount)::text AS value FROM patient_contracts GROUP BY 1`,
  'closed days (total)': `SELECT '' AS key, coalesce(sum(total), 0)::text AS value FROM day_closures`,
};

const quote = (name: string): string => `"${name.replace(/"/g, '""')}"`;

const valueAsText = (column: string, type: string): string => {
  if (type === 'bytea') return quote(column);
  // A wider scale (1.50 → 1.500) is the same amount
  if (type === 'numeric') return `trim_scale(${quote(column)})::text`;
  return `${quote(column)}::text`;
};

const snapshotTable = async (ds: DataSource, table: string): Promise<TableSnapshot> => {
  const columns: { name: string; type: string }[] = await ds.query(
    `SELECT column_name AS name, udt_name AS type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
    [table],
  );
  const pk: { name: string }[] = await ds.query(
    `SELECT a.attname AS name FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
     WHERE i.indisprimary AND i.indrelid = $1::regclass ORDER BY a.attnum`,
    [`public.${quote(table)}`],
  );
  const key = pk.length ? `concat_ws('|', ${pk.map((c) => `${quote(c.name)}::text`).join(', ')})` : `''`;
  const sums = columns.map(
    (c, i) =>
      `sum(('x' || substr(md5(${key} || '|' || coalesce(md5(${valueAsText(c.name, c.type)}), 'null')), 1, 15))::bit(60)::bigint)::text AS h${i}, count(${quote(c.name)}) AS f${i}`,
  );
  const [row] = await ds.query(`SELECT count(*) AS n${sums.length ? `, ${sums.join(', ')}` : ''} FROM ${quote(table)}`);
  return {
    rows: Number(row.n),
    columns: Object.fromEntries(columns.map((c, i) => [c.name, row[`h${i}`] ?? '0'])),
    filled: Object.fromEntries(columns.map((c, i) => [c.name, Number(row[`f${i}`])])),
  };
};

/** Pass `before` for the second snapshot: growing tables are then read with the old columns only. */
export const takeSnapshot = async (ds: DataSource, before?: DatabaseSnapshot): Promise<DatabaseSnapshot> => {
  const names: { name: string }[] = await ds.query(
    `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`,
  );
  const tables: Record<string, TableSnapshot> = {};
  for (const { name } of names) tables[name] = await snapshotTable(ds, name);

  const grownRows: Record<string, string[]> = {};
  for (const table of GROWING_TABLES) {
    if (!tables[table]) continue;
    const columns = Object.keys((before?.tables[table] ?? tables[table]).columns).filter((c) => c in tables[table].columns).sort();
    const rows: { row: string }[] = await ds.query(`SELECT jsonb_build_array(${columns.map(quote).join(', ')})::text AS row FROM ${quote(table)}`);
    grownRows[table] = rows.map((r) => r.row);
  }

  const sequences: { name: string; value: string }[] = await ds.query(
    `SELECT sequencename AS name, coalesce(last_value::text, 'unused') AS value FROM pg_sequences WHERE schemaname = 'public'`,
  );

  const figures: Record<string, string> = {};
  for (const [title, query] of Object.entries(FIGURES)) {
    const rows: { key: string; value: string }[] = await ds.query(`${query} ORDER BY 1`);
    for (const r of rows) figures[r.key ? `${title}: ${r.key}` : title] = r.value;
  }

  return { tables, grownRows, sequences: Object.fromEntries(sequences.map((s) => [s.name, s.value])), figures };
};

/** Every table, column, constraint, index and enum value as one line of text. */
export const describeSchema = async (ds: DataSource): Promise<string[]> => {
  const rows: { line: string }[] = await ds.query(`
    SELECT format('column %s.%s %s%s %s default %s', c.table_name, c.column_name, c.udt_name,
      coalesce('(' || coalesce(c.character_maximum_length::text, c.numeric_precision || ',' || c.numeric_scale) || ')', ''),
      CASE c.is_nullable WHEN 'YES' THEN 'null' ELSE 'not null' END, coalesce(c.column_default, 'none')) AS line
    FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
    WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
    UNION ALL
    SELECT format('constraint %s.%s %s', r.relname, k.conname, pg_get_constraintdef(k.oid))
    FROM pg_constraint k JOIN pg_class r ON r.oid = k.conrelid JOIN pg_namespace n ON n.oid = r.relnamespace WHERE n.nspname = 'public'
    UNION ALL
    SELECT format('index %s', indexdef) FROM pg_indexes WHERE schemaname = 'public'
    UNION ALL
    SELECT format('enum %s %s', t.typname, e.enumlabel)
    FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public'
    ORDER BY 1`);
  return rows.map((r) => r.line);
};
