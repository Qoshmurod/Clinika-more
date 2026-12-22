import { Gender } from '../constants/enums';
import { compatible, normalizePhone, parseBirth, parseGender, patronymicStem, personKey, splitFullName, toPersonDraft } from './person-normalizer';

describe('splitFullName', () => {
  it('Familiya Ism Sharif', () => {
    expect(splitFullName('Aliyev Anvar Karimovich')).toEqual({ last: 'Aliyev', first: 'Anvar', middle: 'Karimovich' });
  });

  it('two-word patronymic stays in middle', () => {
    expect(splitFullName('Karimova Dilnoza Rustam qizi')).toEqual({ last: 'Karimova', first: 'Dilnoza', middle: 'Rustam qizi' });
  });

  it('two words → no middle; extra spaces and commas collapse', () => {
    expect(splitFullName('  Иванов,   Иван ')).toEqual({ last: 'Иванов', first: 'Иван', middle: null });
  });

  it('single word → null', () => {
    expect(splitFullName('Aliyev')).toBeNull();
    expect(splitFullName('   ')).toBeNull();
  });
});

describe('normalizePhone', () => {
  it('9 digits → +998…', () => {
    expect(normalizePhone('90 123 45 67')).toBe('+998901234567');
    expect(normalizePhone('(90) 123-45-67')).toBe('+998901234567');
  });

  it('12 digits starting with 998 → +…', () => {
    expect(normalizePhone('998901234567')).toBe('+998901234567');
    expect(normalizePhone('+998 90 123 45 67')).toBe('+998901234567');
  });

  it('anything else stays as written; empty / no digits → null', () => {
    expect(normalizePhone('+7 912 345 67 89')).toBe('+7 912 345 67 89');
    expect(normalizePhone('')).toBeNull();
    expect(normalizePhone(' - ')).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });
});

describe('parseBirth', () => {
  it('dd.mm.yyyy', () => {
    expect(parseBirth('21.05.1990')).toEqual({ date: '1990-05-21', year: 1990 });
    expect(parseBirth('1/2/1985')).toEqual({ date: '1985-02-01', year: 1985 });
  });

  it('yyyy-mm-dd (also with a time part)', () => {
    expect(parseBirth('1990-05-21')).toEqual({ date: '1990-05-21', year: 1990 });
    expect(parseBirth('1990-05-21T00:00:00Z')).toEqual({ date: '1990-05-21', year: 1990 });
  });

  it('year only → no date (D11)', () => {
    expect(parseBirth('1985')).toEqual({ date: null, year: 1985 });
    expect(parseBirth('1985 y.')).toEqual({ date: null, year: 1985 });
  });

  it('Excel serial → date', () => {
    expect(parseBirth('45000')).toEqual({ date: '2023-03-15', year: 2023 });
    expect(parseBirth('32649')).toEqual({ date: '1989-05-21', year: 1989 });
  });

  it('invalid, future or too old → nothing', () => {
    expect(parseBirth('31.02.1990')).toEqual({ date: null, year: null });
    expect(parseBirth('01.01.2999')).toEqual({ date: null, year: null });
    expect(parseBirth('1850')).toEqual({ date: null, year: null });
    expect(parseBirth('noma’lum')).toEqual({ date: null, year: null });
    expect(parseBirth('')).toEqual({ date: null, year: null });
  });
});

describe('parseGender', () => {
  it.each([
    ['Ж', Gender.FEMALE],
    ['ayol', Gender.FEMALE],
    ['Аёл', Gender.FEMALE],
    ['female', Gender.FEMALE],
    ['F', Gender.FEMALE],
    ['жен.', Gender.FEMALE],
    ['М', Gender.MALE],
    ['M', Gender.MALE],
    ['erkak', Gender.MALE],
    ['Мужской', Gender.MALE],
    ['male', Gender.MALE],
  ])('%s → %s', (input, expected) => {
    expect(parseGender(input)).toBe(expected);
  });

  it('unknown → null', () => {
    expect(parseGender('')).toBeNull();
    expect(parseGender('x')).toBeNull();
  });
});

describe('personKey', () => {
  it('ignores case, apostrophe variants and spacing', () => {
    expect(personKey({ lastName: 'O‘tkirov', firstName: 'Anvar' })).toBe(personKey({ lastName: "o'tkirov ", firstName: 'ANVAR' }));
    expect(personKey({ lastName: 'Aliyev', firstName: 'Anvar' })).not.toBe(personKey({ lastName: 'Aliyev', firstName: 'Akmal' }));
  });
});

describe('compatible', () => {
  const base = { phone: null, birthDate: null, birthYear: null };

  it('phones that differ (last 9 digits) → false', () => {
    expect(compatible({ ...base, phone: '+998901234567' }, { ...base, phone: '+998911111111' })).toBe(false);
  });

  it('same phone written differently → true', () => {
    expect(compatible({ ...base, phone: '+998901234567' }, { ...base, phone: '90 123 45 67' })).toBe(true);
  });

  it('one side empty → true', () => {
    expect(compatible({ ...base, phone: '+998901234567' }, base)).toBe(true);
    expect(compatible(base, { ...base, birthDate: '1990-05-21' })).toBe(true);
  });

  it('birth date / year conflicts → false; year matches the date year → true', () => {
    expect(compatible({ ...base, birthDate: '1990-05-21' }, { ...base, birthDate: '1990-05-22' })).toBe(false);
    expect(compatible({ ...base, birthYear: 1985 }, { ...base, birthDate: '1990-05-21' })).toBe(false);
    expect(compatible({ ...base, birthYear: 1990 }, { ...base, birthDate: '1990-05-21' })).toBe(true);
  });

  it('patronymics: different stems contradict; suffix forms, apostrophes and case do not matter; a missing one never contradicts', () => {
    const m = (middleName: string | null) => ({ ...base, middleName });
    expect(compatible(m('Botirovich'), m('Anvarovich'))).toBe(false);
    expect(compatible(m('Anvarovich'), m('Anvar o‘g‘li'))).toBe(true);
    expect(compatible(m("ANVAR O'G'LI"), m('anvarovich'))).toBe(true);
    expect(compatible(m('Rustam qizi'), m('Rustamovna'))).toBe(true);
    expect(compatible(m('Rustam qizi'), m('Botirovna'))).toBe(false);
    expect(compatible(m('Анварович'), m('Анвар ўғли'))).toBe(true);
    expect(compatible(m('Botirovich'), m(null))).toBe(true);
    expect(compatible(m(null), m('Anvarovich'))).toBe(true);
  });
});

describe('patronymicStem', () => {
  it.each([
    ['Anvarovich', 'anvar'],
    ['Anvar o‘g‘li', 'anvar'],
    ["Anvar og'li", 'anvar'],
    ['Anvar ugli', 'anvar'],
    ['Anvar-o‘g‘li', 'anvar'],
    ['Dilshodovna', 'dilshod'],
    ['Dilshod qizi', 'dilshod'],
    ['Dilshod kizi', 'dilshod'],
    ['Aliyevich', 'ali'],
    ['Ali o‘g‘li', 'ali'],
    ['Sergeyevich', 'serge'],
    ['Sergeevich', 'serge'],
    ['Анварович', 'анвар'],
    ['Анвар оглы', 'анвар'],
    ['Анвар угли', 'анвар'],
    ['Анвар ўғли', 'анвар'],
    ['Дильшодовна', 'дильшод'],
    ['Дильшод кызы', 'дильшод'],
    ['Дильшод кизи', 'дильшод'],
    ['Дильшод қизи', 'дильшод'],
    ['Евгеньевич', 'евгень'],
    ['K.', 'k'],
  ])('%s → %s', (middle, stem) => {
    expect(patronymicStem(middle)).toBe(stem);
  });

  it('an initial matches the patronymic it starts', () => {
    const m = (middleName: string) => ({ phone: null, birthDate: null, middleName });
    expect(compatible(m('B.'), m('Botirovich'))).toBe(true);
    expect(compatible(m('A.'), m('Botirovich'))).toBe(false);
  });
});

describe('toPersonDraft', () => {
  it('full name column + phone + birth + gender', () => {
    const draft = toPersonDraft(['1', 'Aliyev Anvar Karimovich', '90 123 45 67', '21.05.1990', 'Erkak', 'Hisobchi'], {
      full: 1,
      phone: 2,
      birth: 3,
      gender: 4,
      position: 5,
    });
    expect(draft).toEqual({
      lastName: 'Aliyev',
      firstName: 'Anvar',
      middleName: 'Karimovich',
      phone: '+998901234567',
      birthDate: '1990-05-21',
      birthYear: 1990,
      gender: Gender.MALE,
      address: null,
      passport: null,
      position: 'Hisobchi',
    });
  });

  it('separate columns win over the full name column', () => {
    const draft = toPersonDraft(['Aliyev Anvar', 'Karimov', 'Akmal', ''], { full: 0, last: 1, first: 2, middle: 3 });
    expect(draft).toMatchObject({ lastName: 'Karimov', firstName: 'Akmal', middleName: null });
  });

  it('a multi-word value in the only name column is split', () => {
    expect(toPersonDraft(['Aliyev Anvar'], { first: 0 })).toMatchObject({ lastName: 'Aliyev', firstName: 'Anvar' });
  });

  it('missing first or last name, or a name part without letters → error', () => {
    expect(toPersonDraft(['Aliyev'], { full: 0 })).toEqual({ error: expect.any(String) });
    expect(toPersonDraft(['Aliyev', ''], { last: 0, first: 1 })).toEqual({ error: expect.any(String) });
    expect(toPersonDraft(['Jami 25'], { full: 0 })).toEqual({ error: expect.any(String) });
    expect(toPersonDraft(['Aliyev A'], { full: 0 })).toEqual({ error: expect.any(String) });
  });

  it('a patronymic initial is enough', () => {
    expect(toPersonDraft(['Aliyev Anvar K.'], { full: 0 })).toMatchObject({ lastName: 'Aliyev', firstName: 'Anvar', middleName: 'K.' });
  });
});
