import { normalizeName } from './name-normalize';
import { matchByName, NameCandidate, parseSearchQuery } from './search-query';

const NOW = new Date('2026-11-29T10:00:00Z');

describe('normalizeName', () => {
  it.each([
    ['Qodirov', 'Kodirov'],
    ['Қодиров', 'Qodirov'],
    ['G‘ulomov', 'Gulomov'],
    ["G'ulomov", 'Ғуломов'],
    ['Xasanov', 'Hasanov'],
    ['Khasanov', 'Хасанов'],
    ['To‘xtayev', 'Тўхтаев'],
    ['Yevgeniy', 'Евгений'],
    ['Каримов', 'karimov'],
    ['Abdulla-Zoda', 'Abdullazoda'],
    ['Shohruh', 'Шохрух'],
    ['Isxoq', 'Исҳоқ'],
    ["Is'hoq", 'Isxoq'],
  ])('%s ≈ %s', (a, b) => {
    expect(normalizeName(a)).toBe(normalizeName(b));
  });

  it('keeps different names apart', () => {
    expect(normalizeName('Karimov')).not.toBe(normalizeName('Kerimov'));
    expect(normalizeName('Aziz')).not.toBe(normalizeName('Aziza'));
    expect(normalizeName('Botirovich')).toBe('botirovich');
  });
});

describe('parseSearchQuery', () => {
  it.each([
    ['+998 90 123 45 67', '998901234567'],
    ['998901234567', '998901234567'],
    ['90 123-45-67', '901234567'],
    ['(90) 123 45 67', '901234567'],
  ])('phone: %s', (text, phone) => {
    expect(parseSearchQuery(text, NOW)).toEqual({ kind: 'phone', phone });
  });

  it('last name, first name and year, any order and script', () => {
    expect(parseSearchQuery('Karimov Aziz 1990', NOW)).toEqual({ kind: 'name', words: ['karimov', 'aziz'], year: 1990 });
    expect(parseSearchQuery('1990 Азиз Каримов', NOW)).toEqual({ kind: 'name', words: ['aziz', 'karimov'], year: 1990 });
  });

  it('a full birth date gives its year', () => {
    expect(parseSearchQuery('Karimov Aziz 15.03.1990', NOW)).toEqual({ kind: 'name', words: ['karimov', 'aziz'], year: 1990 });
  });

  it('keeps the patronymic as an extra word', () => {
    expect(parseSearchQuery('Karimov Aziz Botirovich 1990', NOW)).toMatchObject({ words: ['karimov', 'aziz', 'botirovich'] });
  });

  it.each([
    ['one name only', 'Karimov 1990'],
    ['no year', 'Karimov Aziz'],
    ['two years', 'Karimov Aziz 1990 1991'],
    ['future year', 'Karimov Aziz 2031'],
    ['too old', 'Karimov Aziz 1850'],
    ['short phone', '12345678'],
    ['empty', '   '],
  ])('invalid: %s', (_label, text) => {
    expect(parseSearchQuery(text, NOW)).toEqual({ kind: 'invalid' });
  });
});

describe('matchByName', () => {
  const p = (id: string, lastName: string, firstName: string, middleName: string | null = null): NameCandidate => ({ id, lastName, firstName, middleName });
  const born1990 = [
    p('1', 'Karimov', 'Aziz', 'Botirovich'),
    p('2', 'Karimov', 'Aziz', 'Salimovich'),
    p('3', 'Karimova', 'Dilnoza'),
    p('4', 'Qodirov', 'Jasur'),
  ];

  it('needs both the last and the first name', () => {
    expect(matchByName(born1990, ['karimova', 'dilnoza']).map((c) => c.id)).toEqual(['3']);
    expect(matchByName(born1990, ['karimova', 'aziz'])).toEqual([]);
    expect(matchByName(born1990, ['dilnoza', 'salimovich'])).toEqual([]);
  });

  it('matches across spellings', () => {
    expect(matchByName(born1990, [normalizeName('Кодиров'), normalizeName('Жасур')]).map((c) => c.id)).toEqual(['4']);
  });

  it('two namesakes → both, unless the patronymic picks one', () => {
    expect(matchByName(born1990, ['karimov', 'aziz']).map((c) => c.id)).toEqual(['1', '2']);
    expect(matchByName(born1990, ['karimov', 'aziz', 'botirovich']).map((c) => c.id)).toEqual(['1']);
    expect(matchByName(born1990, ['karimov', 'aziz', normalizeName('Botir')]).map((c) => c.id)).toEqual(['1']);
    expect(matchByName(born1990, ['karimov', 'aziz', 'olimovich']).map((c) => c.id)).toEqual(['1', '2']);
  });
});
