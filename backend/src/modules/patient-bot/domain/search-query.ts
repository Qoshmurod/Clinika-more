import { normalizeName } from './name-normalize';

/** What a patient typed into the bot's search: a phone number, or last name + first name (+ patronymic) + birth year. */
export type SearchQuery =
  | { kind: 'phone'; phone: string }
  | { kind: 'name'; words: string[]; year: number }
  | { kind: 'invalid' };

const MIN_PHONE_DIGITS = 9;
const MIN_BIRTH_YEAR = 1900;

/** Letters of any script plus the apostrophes used in Uzbek Latin (o‘, g‘). */
const WORD = /[\p{L}'`´‘’ʻʼ-]+/gu;

export const parseSearchQuery = (text: string, now: Date = new Date()): SearchQuery => {
  const trimmed = text.trim();
  const digits = trimmed.replace(/\D/g, '');
  const letters = trimmed.match(WORD) ?? [];
  // "+998 90 123 45 67", "901234567", "90-123-45-67": digits only (and the plus / separators)
  if (digits.length >= MIN_PHONE_DIGITS && !letters.some((w) => /\p{L}/u.test(w))) {
    return { kind: 'phone', phone: digits };
  }
  const years = trimmed.match(/\b\d{4}\b/g) ?? [];
  const words = letters.map(normalizeName).filter((w) => w.length >= 2);
  if (years.length !== 1 || words.length < 2) return { kind: 'invalid' };
  const year = Number(years[0]);
  if (year < MIN_BIRTH_YEAR || year > now.getFullYear()) return { kind: 'invalid' };
  return { kind: 'name', words, year };
};

export interface NameCandidate {
  id: string;
  firstName: string;
  lastName: string;
  middleName: string | null;
}

/**
 * Patients whose last AND first name both appear among the typed words (birth year already filtered in SQL). When
 * several match, the remaining words are compared with the patronymic ("Botirovich", "Botir o‘g‘li" → starts with
 * "botir") — if that does not leave exactly one, every match is returned and the caller decides.
 */
export const matchByName = <T extends NameCandidate>(candidates: T[], words: string[]): T[] => {
  const typed = new Set(words);
  const matched = candidates.filter((c) => typed.has(normalizeName(c.lastName)) && typed.has(normalizeName(c.firstName)));
  if (matched.length <= 1) return matched;
  const narrowed = matched.filter((c) => {
    const rest = words.filter((w) => w !== normalizeName(c.lastName) && w !== normalizeName(c.firstName));
    const middle = c.middleName ? normalizeName(c.middleName) : '';
    return rest.length > 0 && !!middle && rest.some((w) => w.length >= 3 && (middle.startsWith(w) || w.startsWith(middle)));
  });
  return narrowed.length === 1 ? narrowed : matched;
};
