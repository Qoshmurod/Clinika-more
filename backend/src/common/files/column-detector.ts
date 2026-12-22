import { BadRequestException } from '@nestjs/common';

export type PersonField = 'full' | 'last' | 'first' | 'middle' | 'phone' | 'birth' | 'gender' | 'position' | 'address' | 'passport';

export interface DetectedColumns {
  /** Index of the header row in `rows`; -1 when the table has no header. */
  headerIndex: number;
  columns: Partial<Record<PersonField, number>>;
}

/** The header is looked for in the first rows only (titles and notes may come before it). */
const HEADER_SEARCH_ROWS = 15;
const NO_HEADER_SAMPLE_ROWS = 20;
/** Longer cells are titles or notes, not column headers. */
const MAX_HEADER_LENGTH = 60;

/** "F.I.O", "Ф.И.О.", "F. I. Sh.", "ФИШ" — the whole cell or its first word without dots / spaces. */
const FULL_ABBREVIATIONS = new Set(['fio', 'фио', 'fish', 'фиш']);
const DOTTED_ABBREVIATIONS = ['f.i.o', 'ф.и.о', 'f.i.sh', 'ф.и.ш'];
const FULL_PHRASES = [
  'full name', 'полное имя', 'имя фамилия', 'фамилия имя', 'toliq ism', 'тўлиқ исм', 'тулик исм',
  'ism-familiya', 'ism familiya', 'familiya ism', 'familiya-ism',
  'ism-sharif', 'ism sharif', 'ismi sharifi', 'исм-шариф', 'исм шариф', 'исми шарифи', 'исм-фамилия', 'исм фамилия',
];

/**
 * Header words per field, matched against whole words of a header cell (with their usual suffix forms), never as
 * bare prefixes — "Ismoilov", "Telmanov", "Yilmaz" are surnames, not headers. Checked in this order; a cell gets the
 * first field it matches (patronymic before name: "Otasining ismi").
 */
const FIELD_WORDS: [Exclude<PersonField, 'full'>, RegExp, string[]][] = [
  ['last', /^(familiya(si|lari)?|фамилия(си|лари)?|surname|lastname)$/u, ['last name', 'family name']],
  ['middle', /^(otasining|отасининг|sharif(i)?|шариф(и)?|отчество|middle|patronymic)$/u, []],
  ['first', /^(ism(i|lari)?|исм(и|лари)?|имя|firstname|name)$/u, ['first name']],
  ['phone', /^(tel|тел|telefon(i|lari|lar)?|телефон(и|а|лари)?|phone|mobile?|mobil|моб|мобильный)$/u, []],
  ['birth', /^(tug|tugilgan|туғ|туг|туғилган|тугилган|yil(i)?|йил(и)?|year|birth|birthday|dob|рождения|рождение|рожд|год(а)?)$/u, ['date of birth']],
  ['gender', /^(jins(i)?|жинс(и)?|gender|sex|пол)$/u, []],
  ['position', /^(lavozim(i)?|лавозим(и)?|должность|position|kasb(i)?|касб(и)?|профессия)$/u, []],
  ['address', /^(manzil(i)?|манзил(и)?|адрес|address|yashash|яшаш)$/u, []],
  ['passport', /^(pasport(i)?|паспорт(а|ные|ный)?|passport)$/u, []],
];

const normalizeHeader = (text: string): string =>
  text.toLowerCase().replace(/[‘’ʻʼ`'ʹ´]/g, '').replace(/\s+/g, ' ').trim();

const wordsOf = (header: string): string[] => header.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

const matchesField = (header: string, words: string[], re: RegExp, phrases: string[]): boolean =>
  phrases.some((p) => header.includes(p)) || words.some((w) => re.test(w));

const isHeaderWord = (word: string): boolean => FULL_ABBREVIATIONS.has(word) || FIELD_WORDS.some(([, re]) => re.test(word));

/** Words that qualify a header ("XODIMNING TO‘LIQ ISMI", "ПОЛНОЕ ИМЯ СОТРУДНИКА", "Employee Full Name"). */
const FILLER_WORDS = new Set([
  'toliq', 'tuliq', 'xodim', 'xodimning', 'xodimlar', 'xodimlarning', 'bemor', 'bemorning', 'mijoz', 'mijozning', 'ishchi',
  'ishchining', 'xizmatchi', 'va', 'тўлиқ', 'тулик', 'ходим', 'ходимнинг', 'ходимлар', 'бемор', 'беморнинг', 'мижоз',
  'мижознинг', 'полное', 'полностью', 'сотрудник', 'сотрудника', 'работник', 'работника', 'пациент', 'пациента', 'клиент',
  'клиента', 'и', 'employee', 'employees', 'full', 'patient', 'client', 'staff', 'worker', 'and', 'of', 'the',
]);

const fieldOf = (cell: string): PersonField | null => {
  const header = normalizeHeader(cell);
  if (!header || header.length > MAX_HEADER_LENGTH) return null;
  const tokens = header.split(' ').map((t) => t.replace(/[.\-_,/\\()]/g, ''));
  if (FULL_ABBREVIATIONS.has(header.replace(/[\s.\-_,/\\()]/g, '')) || tokens.some((t) => FULL_ABBREVIATIONS.has(t))) return 'full';
  if (DOTTED_ABBREVIATIONS.some((a) => header.includes(a)) || FULL_PHRASES.some((p) => header.includes(p))) return 'full';
  const words = wordsOf(header);
  const [[, lastRe, lastPhrases], , [, firstRe, firstPhrases]] = FIELD_WORDS;
  // "Familiyasi, ismi, sharifi" / "Фамилия, имя, отчество" in one column = the full name
  if (matchesField(header, words, lastRe, lastPhrases) && matchesField(header, words, firstRe, firstPhrases)) return 'full';
  return FIELD_WORDS.find(([, re, phrases]) => matchesField(header, words, re, phrases))?.[0] ?? null;
};

/**
 * A name cell that reads like a person ("Ism Jasur Karimov", "NAME BEKZOD SOBIROV"): several capitalised words of which
 * at least two are not header words. A real header names the column.
 */
const looksLikePerson = (cell: string): boolean => {
  const raw = cell.trim().split(/\s+/);
  if (raw.length < 2 || !raw.every((w) => /^\p{Lu}/u.test(w))) return false;
  // words split on spaces, hyphens and dots ("ISM-SHARIFI" → ism, sharifi); initials ("F.", "I.") are not words
  const tokens = wordsOf(normalizeHeader(cell)).filter((t) => t.length >= 2);
  return tokens.filter((w) => !isHeaderWord(w) && !FILLER_WORDS.has(w)).length >= 2;
};

const isEmptyRow = (row: string[]): boolean => row.every((cell) => !String(cell ?? '').trim());

const headerColumns = (row: string[]): Partial<Record<PersonField, number>> | null => {
  const found: Partial<Record<PersonField, number>> = {};
  for (const [index, cell] of row.entries()) {
    const field = fieldOf(String(cell ?? ''));
    if (!field || found[field] !== undefined) continue;
    if ((field === 'full' || field === 'last' || field === 'first') && looksLikePerson(String(cell))) return null;
    found[field] = index;
  }
  return found;
};

const hasName = (c: Partial<Record<PersonField, number>>): boolean => c.full !== undefined || c.last !== undefined || c.first !== undefined;

/** Two words of letters at least ("Aliyev Anvar"), no digits. */
const MULTI_WORD = /^[^\d\s]{2,}\s+[^\d\s]{2,}/u;

/**
 * Finds the header row in the first 15 rows (the one with most recognised columns that has a name column) and
 * maps person fields to column indexes. Without a header, the first column where most cells hold two or more
 * words becomes the full name.
 */
export const detectColumns = (rows: string[][]): DetectedColumns => {
  let best: DetectedColumns | null = null;
  let bestScore = 0;
  for (let index = 0; index < Math.min(rows.length, HEADER_SEARCH_ROWS); index++) {
    if (isEmptyRow(rows[index])) continue;
    const columns = headerColumns(rows[index]);
    if (!columns) continue;
    const score = Object.keys(columns).length;
    if (hasName(columns) && score > bestScore) {
      best = { headerIndex: index, columns };
      bestScore = score;
    }
  }
  if (best) return best;

  const sample = rows.filter((row) => !isEmptyRow(row)).slice(0, NO_HEADER_SAMPLE_ROWS);
  const width = Math.max(0, ...sample.map((row) => row.length));
  for (let col = 0; col < width; col++) {
    const score = sample.filter((row) => MULTI_WORD.test(String(row[col] ?? '').trim())).length;
    if (score > 0 && score >= sample.length / 2) return { headerIndex: -1, columns: { full: col } };
  }
  throw new BadRequestException('F.I.O ustuni topilmadi');
};

/** A person header names the whole name: a full-name column, or surname and name columns. */
const isPersonHeader = (d: DetectedColumns): boolean =>
  d.headerIndex >= 0 && (d.columns.full !== undefined || (d.columns.last !== undefined && d.columns.first !== undefined));

/** The tables of a file that hold the list, each with its own columns, and the ones left out (1-based `number`). */
export interface PersonTables<T extends string[]> {
  used: { rows: T[]; detected: DetectedColumns }[];
  ignored: { number: number; rows: T[] }[];
}

/**
 * Picks the list tables of a file (a spreadsheet has one; a Word document may have one per department): every table
 * whose DETECTED header has the full name (or surname + name) is used — however its header is worded — in document
 * order; the other tables are left out (the caller reports them). Without any such table the old rule stays: the best
 * single table (a header with a name column, else a headerless list of names); none → 400 'F.I.O ustuni topilmadi'.
 */
export const selectPersonTables = <T extends string[]>(tables: T[][]): PersonTables<T> => {
  const detected = tables.map((rows) => {
    try {
      return detectColumns(rows);
    } catch {
      return null; // no name column in this table
    }
  });
  let used = tables.map((_, i) => i).filter((i) => detected[i] && isPersonHeader(detected[i]!));
  if (!used.length) {
    let best = -1;
    let bestScore = -1;
    detected.forEach((d, i) => {
      const score = !d ? -1 : d.headerIndex >= 0 ? 1 + Object.keys(d.columns).length : 0;
      if (score > bestScore) {
        best = i;
        bestScore = score;
      }
    });
    if (best < 0) throw new BadRequestException('F.I.O ustuni topilmadi');
    used = [best];
  }
  return {
    used: used.map((i) => ({ rows: tables[i], detected: detected[i]! })),
    ignored: tables.flatMap((rows, i) => (used.includes(i) ? [] : [{ number: i + 1, rows }])),
  };
};

/** Rows after the header, fully empty rows dropped. */
export const dataRows = <T extends string[]>(rows: T[], detected: DetectedColumns): T[] =>
  rows.slice(detected.headerIndex + 1).filter((row) => !isEmptyRow(row));

/** Header text of every detected column (`#N` when the table has no header) — shown in import results. */
export const columnLabels = (rows: string[][], detected: DetectedColumns): Record<string, string> => {
  const header = detected.headerIndex >= 0 ? rows[detected.headerIndex] : null;
  return Object.fromEntries(
    Object.entries(detected.columns).map(([field, index]) => [field, header?.[index]?.trim() || `#${index + 1}`]),
  );
};
