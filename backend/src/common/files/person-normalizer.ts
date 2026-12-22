import { Gender } from '../constants/enums';
import { PersonField } from './column-detector';

/** A person read from one row of an uploaded list (contract clients, patient import). */
export interface PersonDraft {
  lastName: string;
  firstName: string;
  middleName: string | null;
  phone: string | null;
  /** Full date only; a year alone never becomes a fake date (spec D11). */
  birthDate: string | null;
  birthYear: number | null;
  gender: Gender | null;
  address: string | null;
  passport: string | null;
  position: string | null;
}

/** The facts duplicate checks compare (an existing patient has no `birthYear`, its date gives the year). */
export interface PersonFacts {
  phone: string | null;
  birthDate: string | null;
  birthYear?: number | null;
  /** Patronymic ("Anvarovich", "Anvar o‘g‘li"); compared by its stem (`patronymicStem`). */
  middleName?: string | null;
}

/** Column sizes of `patients` / `contract_clients`. */
export const PERSON_LIMITS = { NAME: 100, PHONE: 32, ADDRESS: 500, PASSPORT: 50, POSITION: 150 } as const;

const MIN_BIRTH_YEAR = 1900;
/** Phones are compared by their last 9 digits (same rule as `GET /patients/check-duplicates`). */
const PHONE_MATCH_DIGITS = 9;
const MIN_PHONE_DIGITS = 7;
const DAY_MS = 86_400_000;
/** Excel day 0 (serials from 61 on; the 1900 leap-year bug only shifts Jan–Feb 1900). */
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
const APOSTROPHES = /[‘’ʻʼ`'ʹ´]/g;

const clean = (value: string | null | undefined): string => (value ?? '').replace(/\s+/g, ' ').trim();

/** "Familiya Ism Sharif…": 1st word surname, 2nd name, the rest patronymic (e.g. "Rustam qizi"). */
export const splitFullName = (value: string | null | undefined): { last: string; first: string; middle: string | null } | null => {
  const words = clean((value ?? '').replace(/[,;]+/g, ' ')).split(' ').filter(Boolean);
  if (words.length < 2) return null;
  return { last: words[0], first: words[1], middle: words.slice(2).join(' ') || null };
};

/** 9 digits → +998XXXXXXXXX, 12 digits "998…" → "+998…", anything else as written; no digits → null. */
export const normalizePhone = (value: string | null | undefined): string | null => {
  const raw = clean(value);
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 9) return `+998${digits}`;
  if (digits.length === 12 && digits.startsWith('998')) return `+${digits}`;
  return raw.slice(0, PERSON_LIMITS.PHONE);
};

const NO_BIRTH = { date: null, year: null } as const;

const plausibleYear = (year: number, today: Date): boolean => year >= MIN_BIRTH_YEAR && year <= today.getFullYear();

const fromParts = (year: number, month: number, day: number, today: Date): { date: string | null; year: number | null } => {
  const time = Date.UTC(year, month - 1, day);
  const d = new Date(time);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return NO_BIRTH;
  if (!plausibleYear(year, today) || time > today.getTime()) return NO_BIRTH;
  return { date: d.toISOString().slice(0, 10), year };
};

const twoDigitYear = (yy: number, today: Date): number => (yy <= today.getFullYear() % 100 ? 2000 + yy : 1900 + yy);

/** dd.mm.yyyy (also / and -, 2-digit years), yyyy-mm-dd, an Excel serial, or a year alone (→ year only). */
export const parseBirth = (value: string | null | undefined, today: Date = new Date()): { date: string | null; year: number | null } => {
  const v = clean(value);
  if (!v) return NO_BIRTH;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(v);
  if (m) return fromParts(Number(m[1]), Number(m[2]), Number(m[3]), today);
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})$/.exec(v);
  if (m) {
    const year = m[3].length === 2 ? twoDigitYear(Number(m[3]), today) : Number(m[3]);
    return fromParts(year, Number(m[2]), Number(m[1]), today);
  }
  if (/^\d{4}$/.test(v)) return plausibleYear(Number(v), today) ? { date: null, year: Number(v) } : NO_BIRTH;
  if (/^\d{5}(\.\d+)?$/.test(v)) {
    const d = new Date(EXCEL_EPOCH + Math.floor(Number(v)) * DAY_MS);
    return fromParts(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), today);
  }
  const year = /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(v);
  return year && plausibleYear(Number(year[1]), today) ? { date: null, year: Number(year[1]) } : NO_BIRTH;
};

const FEMALE_EXACT = ['f', 'ж', 'a', 'а', 'w', 'female', 'woman', 'ayol', 'аёл'];
const FEMALE_PREFIX = ['fem', 'жен', 'ayol', 'аёл', 'хотин', 'xotin', 'qiz'];
const MALE_EXACT = ['m', 'м', 'e', 'э', 'male', 'man', 'erkak', 'эркак'];
const MALE_PREFIX = ['male', 'муж', 'erk', 'эрк'];

/** erkak/ayol, М/Ж, male/female, M/F (Latin and Cyrillic). */
export const parseGender = (value: string | null | undefined): Gender | null => {
  const g = clean(value).toLowerCase().replace(/[.\s]/g, '');
  if (!g) return null;
  if (FEMALE_EXACT.includes(g) || FEMALE_PREFIX.some((p) => g.startsWith(p))) return Gender.FEMALE;
  if (MALE_EXACT.includes(g) || MALE_PREFIX.some((p) => g.startsWith(p))) return Gender.MALE;
  return null;
};

/** Name part of the duplicate key: case, apostrophe variants (o‘ / o' / oʻ) and spacing do not matter. */
export const normalizeName = (value: string): string => clean(value.replace(APOSTROPHES, '')).toLowerCase();

/** Duplicate key: surname + name. Phone and birth are compared separately (`compatible`). */
export const personKey = (d: { lastName: string; firstName: string }): string => `${normalizeName(d.lastName)}|${normalizeName(d.firstName)}`;

const phoneTail = (phone: string | null): string | null => {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= MIN_PHONE_DIGITS ? digits.slice(-PHONE_MATCH_DIGITS) : null;
};

const yearOf = (p: PersonFacts): number | null => (p.birthDate ? Number(p.birthDate.slice(0, 4)) : (p.birthYear ?? null));

/** A separate patronymic word after the father's name: "Anvar o‘g‘li", "Dilshod qizi", "Анвар оглы", "Анвар ўғли". */
const PATRONYMIC_WORDS = new Set(['ogli', 'ugli', 'qizi', 'kizi', 'оглы', 'огли', 'угли', 'ўғли', 'кызы', 'кизи', 'қизи']);
/** A suffix attached to the father's name: "Anvarovich", "Dilshodovna", "Анварович", "Евгеньевна". */
const PATRONYMIC_SUFFIX = /(ovich|evich|ovna|evna|ович|евич|овна|евна)$/u;
/** "Ali" + "-yevich" → "Aliy", "Sergey" → "Serge": a trailing y/й after a vowel is dropped on both sides. */
const TRAILING_Y = /([aeiouаеёиоуыэюяў])[yй]$/u;

/**
 * The father's name a patronymic is made of, normalized (lower case, apostrophe variants removed): "Anvarovich",
 * "Anvar o‘g‘li", "anvar ogli" → "anvar". An initial ("K.") stays a single letter; nothing left → ''.
 */
export const patronymicStem = (middle: string): string => {
  const words = clean(normalizeName(middle).replace(/[-.]+/g, ' ')).split(' ').filter(Boolean);
  if (words.length > 1 && PATRONYMIC_WORDS.has(words[words.length - 1])) words.pop();
  let stem = words.join(' ');
  if (words.length === 1 && !PATRONYMIC_WORDS.has(stem)) {
    const bare = stem.replace(PATRONYMIC_SUFFIX, '');
    if (bare.length >= 2) stem = bare;
  } else if (words.length === 1) {
    stem = '';
  }
  return stem.replace(TRAILING_Y, '$1');
};

/** Both patronymics known and made of different names → different people; an initial must start the other one. */
const patronymicsDiffer = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const sa = a ? patronymicStem(a) : '';
  const sb = b ? patronymicStem(b) : '';
  if (!sa || !sb) return false;
  if (sa.length === 1 || sb.length === 1) return sa[0] !== sb[0];
  return sa !== sb;
};

/**
 * Same person unless the phones (last 9 digits), the birth dates / years or the patronymics (both given, different
 * father's names) contradict; a missing value never contradicts.
 */
export const compatible = (a: PersonFacts, b: PersonFacts): boolean => {
  const pa = phoneTail(a.phone);
  const pb = phoneTail(b.phone);
  if (pa && pb && pa !== pb) return false;
  if (patronymicsDiffer(a.middleName, b.middleName)) return false;
  if (a.birthDate && b.birthDate) return a.birthDate.slice(0, 10) === b.birthDate.slice(0, 10);
  const ya = yearOf(a);
  const yb = yearOf(b);
  return !ya || !yb || ya === yb;
};

const NAME_ERROR = 'Familiya yoki ism topilmadi';
const letters = (name: string): number => (name.match(/\p{L}/gu) ?? []).length;
/** Surname and name need at least two letters ("25" of a "Jami 25" total row, a lone "A" are not names). */
const validName = (name: string, minLetters = 2): boolean => name.length <= PERSON_LIMITS.NAME && letters(name) >= minLetters;
const optional = (value: string, max: number): string | null => (value ? value.slice(0, max) : null);

/** Maps one table row to a person; rows without a usable surname + name become `{ error }`. */
export const toPersonDraft = (row: string[], columns: Partial<Record<PersonField, number>>): PersonDraft | { error: string } => {
  const cell = (field: PersonField): string => (columns[field] === undefined ? '' : clean(row[columns[field]!]));
  let last = cell('last');
  let first = cell('first');
  let middle = cell('middle') || null;
  if (!last || !first) {
    const split = splitFullName(cell('full') || (!last ? first : '') || (!first ? last : ''));
    if (!split) return { error: NAME_ERROR };
    ({ last, first } = split);
    middle = split.middle ?? middle;
  }
  // a patronymic may be a lone initial ("K.")
  if (!validName(last) || !validName(first) || (middle !== null && !validName(middle, 1))) {
    return { error: `Familiya yoki ism noto‘g‘ri: ${[last, first, middle].filter(Boolean).join(' ').slice(0, 60)}` };
  }
  const birth = parseBirth(cell('birth'));
  return {
    lastName: last,
    firstName: first,
    middleName: middle,
    phone: normalizePhone(cell('phone')),
    birthDate: birth.date,
    birthYear: birth.year,
    gender: parseGender(cell('gender')),
    address: optional(cell('address'), PERSON_LIMITS.ADDRESS),
    passport: optional(cell('passport'), PERSON_LIMITS.PASSPORT),
    position: optional(cell('position'), PERSON_LIMITS.POSITION),
  };
};

export const isPersonDraft = (value: PersonDraft | { error: string }): value is PersonDraft => !('error' in value);
