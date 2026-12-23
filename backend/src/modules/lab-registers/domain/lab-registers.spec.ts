import { Gender } from '../../../common/constants/enums';
import { FindingItem, findingState, sameItems } from './findings';
import { JOURNAL_COLUMN_KEYS, journalCells, JournalRow } from './journal-columns';

const TZ = 'Asia/Tashkent';
const at = (s: string) => new Date(s);

describe('findings', () => {
  const item = (name: string, value: string | null = null): FindingItem => ({ kind: 'TEST', name, value });

  it('compares items whatever their order', () => {
    expect(sameItems([item('A'), item('B', 'x')], [item('B', 'x'), item('A')])).toBe(true);
    expect(sameItems([item('A')], [item('A', 'x')])).toBe(false);
    expect(sameItems([item('A')], [item('A'), item('A')])).toBe(false);
  });

  it('counts only notifications recorded after the last change', () => {
    const f = { withdrawnAt: null, notRequiredAt: null, changedAt: at('2026-01-02T00:00:00Z') };
    expect(findingState(f, [])).toBe('OPEN');
    expect(findingState(f, [at('2026-01-01T00:00:00Z')])).toBe('OPEN');
    expect(findingState(f, [at('2026-01-03T00:00:00Z')])).toBe('NOTIFIED');
    expect(findingState({ ...f, notRequiredAt: f.changedAt }, [])).toBe('NOT_REQUIRED');
    expect(findingState({ ...f, notRequiredAt: f.changedAt, withdrawnAt: f.changedAt }, [])).toBe('WITHDRAWN');
  });
});

describe('journal cells', () => {
  const columns = JOURNAL_COLUMN_KEYS.map((key) => ({ key, title: key }));
  const row: JournalRow = {
    receivedAt: at('2026-01-01T20:30:00Z'),
    barcode: 'S1',
    sampleType: 'Qon',
    patient: { firstName: 'Test', lastName: 'Bemor', middleName: null, code: 'P-1', birthDate: '1990-01-31', gender: Gender.FEMALE, address: null, phone: null },
    site: null,
    services: ['X', 'Y'],
    startedAt: null,
    rejectReason: null,
    results: [{ name: 'A', value: '1 g/l', positive: false }],
    isolates: [{ name: 'M', quantity: '10^3', sensitivities: ['D S'], positive: true }],
    resultAt: at('2026-01-02T19:30:00Z'),
    performedBy: null,
    approvedBy: { firstName: 'T', lastName: 'M' },
  };
  const cell = (r: JournalRow, key: (typeof JOURNAL_COLUMN_KEYS)[number]) => journalCells(columns, r, 7, TZ)[JOURNAL_COLUMN_KEYS.indexOf(key)];

  it('uses the local day, joins results, marks positives', () => {
    expect(cell(row, 'NUMBER')).toBe('7');
    expect(cell(row, 'RECEIVED_AT')).toBe('02.01.2026 01:30');
    expect(cell(row, 'RESULT_AT')).toBe('03.01.2026');
    expect(cell(row, 'BIRTH_DATE')).toBe('31.01.1990');
    expect(cell(row, 'RESULT')).toBe('A: 1 g/l; M (10^3)');
    expect(cell(row, 'SENSITIVITY')).toBe('M: D S');
    expect(cell(row, 'POSITIVE')).toBe('+');
    expect(cell(row, 'APPROVED_BY')).toBe('M T');
  });

  it('shows why a sample was rejected instead of results', () => {
    expect(cell({ ...row, rejectReason: 'Gemoliz' }, 'RESULT')).toBe('Yaroqsiz: Gemoliz');
  });
});
