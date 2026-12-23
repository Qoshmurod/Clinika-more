import { compareSchemas, compareSnapshots, unknownMigrations } from './compare';
import { DatabaseSnapshot } from './snapshot';

const snapshot = (): DatabaseSnapshot => ({
  tables: {
    patients: { rows: 2, columns: { id: '10', phone: '20', fax: '30' }, filled: { id: 2, phone: 2, fax: 0 } },
    role_permissions: { rows: 1, columns: { permission: '5' }, filled: { permission: 1 } },
  },
  grownRows: { role_permissions: ['["PAYMENTS_VIEW"]'] },
  sequences: { patient_code_seq: '2', receipt_number_seq: 'unused' },
  figures: { 'money received: 2026-01 CASH': '100.00' },
});

const after = (change: (s: DatabaseSnapshot) => void): string[] => {
  const now = snapshot();
  change(now);
  return compareSnapshots(snapshot(), now);
};

describe('compareSnapshots', () => {
  it('accepts what migrations normally do: new tables, columns, permissions, a dropped empty column', () => {
    const problems = after((s) => {
      s.tables.reagents = { rows: 0, columns: {}, filled: {} };
      s.tables.patients.columns.new_column = '1';
      delete s.tables.patients.columns.fax;
      s.tables.role_permissions = { rows: 2, columns: { permission: '9' }, filled: { permission: 2 } };
      s.grownRows.role_permissions.push('["REAGENTS_VIEW"]');
    });
    expect(problems).toEqual([]);
  });

  it.each<[string, (s: DatabaseSnapshot) => void, string]>([
    ['a missing row', (s) => (s.tables.patients.rows = 1), 'table patients: 2 rows before, 1 after'],
    ['a missing table', (s) => delete s.tables.patients, 'table patients is gone (it had 2 rows)'],
    ['a changed value', (s) => (s.tables.patients.columns.phone = '21'), 'column patients.phone: some values changed'],
    ['a dropped column with data', (s) => delete s.tables.patients.columns.phone, 'column patients.phone is gone (2 rows had a value)'],
    ['a lost permission', (s) => (s.grownRows.role_permissions = ['["OTHER"]']), 'table role_permissions: 1 old rows are gone or changed'],
    ['a sequence set back', (s) => (s.sequences.patient_code_seq = '1'), 'sequence patient_code_seq: 2 before, 1 after'],
    ['a sequence that is gone', (s) => delete s.sequences.receipt_number_seq, 'sequence receipt_number_seq: unused before, gone after'],
    ['a different total', (s) => (s.figures['money received: 2026-01 CASH'] = '90.00'), 'money received: 2026-01 CASH: 100.00 before, 90.00 after'],
  ])('reports %s', (_name, change, problem) => {
    expect(after(change)).toEqual([problem]);
  });
});

describe('unknownMigrations', () => {
  it('passes known and retired ones, reports the rest', () => {
    expect(unknownMigrations(['A1', 'PaymentValidUntil1793001000000', 'B2'], ['A1', 'C3'])).toEqual(['B2']);
  });
});

describe('compareSchemas', () => {
  it('separates what is missing from what is left over', () => {
    expect(compareSchemas(['a', 'x'], ['a', 'b'])).toEqual({ missing: ['b'], extra: ['x'] });
  });
});
