import { Gender } from '../../../common/constants/enums';
import { fullName } from '../../../common/utils/person.util';
import { formatDate, formatDateTime } from '../../../common/utils/time.util';

export const JOURNAL_SOURCES = ['ALL', 'PATIENT', 'SITE'] as const;
export type JournalSource = (typeof JOURNAL_SOURCES)[number];

/** What a journal can show. EMPTY is a blank column to fill in by hand; it may be used more than once. */
export const JOURNAL_COLUMN_KEYS = [
  'NUMBER',
  'RECEIVED_AT',
  'BARCODE',
  'SUBJECT',
  'CODE',
  'BIRTH_DATE',
  'GENDER',
  'ADDRESS',
  'PHONE',
  'ORGANIZATION',
  'SAMPLE_TYPE',
  'SERVICES',
  'STARTED_AT',
  'RESULT',
  'SENSITIVITY',
  'POSITIVE',
  'RESULT_AT',
  'PERFORMED_BY',
  'APPROVED_BY',
  'EMPTY',
] as const;
export type JournalColumnKey = (typeof JOURNAL_COLUMN_KEYS)[number];

export interface JournalColumn {
  key: JournalColumnKey;
  title: string;
}

type Person = { firstName: string; lastName: string; middleName?: string | null } | null;

export interface JournalRow {
  receivedAt: Date;
  barcode: string;
  sampleType: string;
  patient: (NonNullable<Person> & { code: string; birthDate: string | null; gender: Gender | null; address: string | null; phone: string | null }) | null;
  site: { actNumber: string; organization: string; objectName: string; address: string | null; name: string } | null;
  services: string[];
  startedAt: Date | null;
  rejectReason: string | null;
  results: { name: string; value: string; positive: boolean }[];
  isolates: { name: string; quantity: string | null; sensitivities: string[]; positive: boolean }[];
  resultAt: Date | null;
  performedBy: Person;
  approvedBy: Person;
}

const GENDER_LABEL: Record<Gender, string> = { [Gender.MALE]: 'Erkak', [Gender.FEMALE]: 'Ayol' };
const isoToLocal = (d: string | null) => (d ? d.split('-').reverse().join('.') : '');

const resultText = (r: JournalRow): string =>
  r.rejectReason ? `Yaroqsiz: ${r.rejectReason}` : [...r.results.map((x) => `${x.name}: ${x.value}`), ...r.isolates.map((i) => (i.quantity ? `${i.name} (${i.quantity})` : i.name))].join('; ');

const CELLS: Record<JournalColumnKey, (r: JournalRow, n: number, tz: string) => string> = {
  NUMBER: (_r, n) => String(n),
  RECEIVED_AT: (r, _n, tz) => formatDateTime(r.receivedAt, tz),
  BARCODE: (r) => r.barcode,
  SUBJECT: (r) => (r.patient ? fullName(r.patient) : r.site ? `${r.site.name} (${r.site.objectName})` : ''),
  CODE: (r) => r.patient?.code ?? r.site?.actNumber ?? '',
  BIRTH_DATE: (r) => isoToLocal(r.patient?.birthDate ?? null),
  GENDER: (r) => (r.patient?.gender ? GENDER_LABEL[r.patient.gender] : ''),
  ADDRESS: (r) => r.patient?.address ?? r.site?.address ?? '',
  PHONE: (r) => r.patient?.phone ?? '',
  ORGANIZATION: (r) => r.site?.organization ?? '',
  SAMPLE_TYPE: (r) => r.sampleType,
  SERVICES: (r) => r.services.join(', '),
  STARTED_AT: (r, _n, tz) => (r.startedAt ? formatDateTime(r.startedAt, tz) : ''),
  RESULT: resultText,
  SENSITIVITY: (r) => r.isolates.filter((i) => i.sensitivities.length).map((i) => `${i.name}: ${i.sensitivities.join(', ')}`).join('; '),
  POSITIVE: (r) => ([...r.results, ...r.isolates].some((x) => x.positive) ? '+' : ''),
  RESULT_AT: (r, _n, tz) => (r.resultAt ? formatDate(r.resultAt, tz) : ''),
  PERFORMED_BY: (r) => fullName(r.performedBy),
  APPROVED_BY: (r) => fullName(r.approvedBy),
  EMPTY: () => '',
};

/** One line of a journal; `n` is its number within the period. */
export const journalCells = (columns: JournalColumn[], row: JournalRow, n: number, tz: string): string[] => columns.map((c) => CELLS[c.key](row, n, tz));
