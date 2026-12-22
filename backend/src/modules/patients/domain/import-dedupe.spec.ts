import { PersonDraft } from '../../../common/files/person-normalizer';
import { dedupe, duplicateRowErrors, ExistingPerson } from './import-dedupe';

const draft = (over: Partial<PersonDraft> = {}): PersonDraft => ({
  lastName: 'Aliyev',
  firstName: 'Anvar',
  middleName: null,
  phone: null,
  birthDate: null,
  birthYear: null,
  gender: null,
  address: null,
  passport: null,
  position: null,
  ...over,
});
const person = (over: Partial<ExistingPerson> = {}): ExistingPerson => ({
  lastName: 'Aliyev',
  firstName: 'Anvar',
  middleName: null,
  phone: null,
  birthDate: null,
  patientCode: 'P-000001',
  ...over,
});

describe('dedupe', () => {
  it('same name + same phone in DB → duplicate', () => {
    const result = dedupe([draft({ phone: '+998901234567' })], [person({ lastName: 'ALIYEV', phone: '90 123 45 67' })]);
    expect(result).toMatchObject({ toCreate: [], duplicatesInDb: 1, duplicatesInFile: 0 });
  });

  it('same name, different phone → new', () => {
    const result = dedupe([draft({ phone: '+998901234567' })], [person({ phone: '+998911111111' })]);
    expect(result.toCreate).toHaveLength(1);
    expect(result.duplicatesInDb).toBe(0);
  });

  it('same name, year only matches birthDate year → duplicate', () => {
    expect(dedupe([draft({ birthYear: 1990 })], [person({ birthDate: '1990-05-21' })]).duplicatesInDb).toBe(1);
    expect(dedupe([draft({ birthYear: 1991 })], [person({ birthDate: '1990-05-21' })]).toCreate).toHaveLength(1);
  });

  it('in-file repeats collapse', () => {
    const result = dedupe(
      [
        draft({ phone: '+998901234567' }),
        draft({ lastName: "aliyev", firstName: 'ANVAR', birthYear: 1990 }),
        draft({ phone: '+998911111111' }),
        draft({ lastName: 'Karimova', firstName: 'Dilnoza' }),
      ],
      [],
    );
    expect(result.duplicatesInFile).toBe(1);
    expect(result.toCreate.map((d) => [d.lastName, d.phone])).toEqual([
      ['Aliyev', '+998901234567'],
      ['Aliyev', '+998911111111'],
      ['Karimova', null],
    ]);
  });

  it('a different name is never a duplicate', () => {
    expect(dedupe([draft({ firstName: 'Akmal' })], [person()]).toCreate).toHaveLength(1);
  });

  it('Karimov Jasur Botirovich vs existing Karimov Jasur Anvarovich → new patient', () => {
    const existing = [person({ lastName: 'Karimov', firstName: 'Jasur', middleName: 'Anvarovich' })];
    const result = dedupe([draft({ lastName: 'Karimov', firstName: 'Jasur', middleName: 'Botirovich' })], existing);
    expect(result.toCreate.map((d) => d.middleName)).toEqual(['Botirovich']);
    expect(result.duplicatesInDb).toBe(0);
  });

  it('two namesakes with different patronymics in one file → two patients', () => {
    const result = dedupe(
      [
        draft({ lastName: 'Karimov', firstName: 'Jasur', middleName: 'Anvarovich' }),
        draft({ lastName: 'Karimov', firstName: 'Jasur', middleName: 'Botirovich' }),
      ],
      [],
    );
    expect(result.toCreate.map((d) => d.middleName)).toEqual(['Anvarovich', 'Botirovich']);
    expect(result.duplicatesInFile).toBe(0);
  });

  it('Anvarovich vs Anvar o‘g‘li → the same person (in the database and inside the file)', () => {
    const existing = [person({ lastName: 'Karimov', firstName: 'Jasur', middleName: 'Anvar o‘g‘li' })];
    expect(dedupe([draft({ lastName: 'Karimov', firstName: 'Jasur', middleName: 'Anvarovich' })], existing).duplicatesInDb).toBe(1);
    const inFile = dedupe(
      [
        draft({ lastName: 'Karimov', firstName: 'Jasur', middleName: 'Anvarovich' }),
        draft({ lastName: 'Karimov', firstName: 'Jasur', middleName: "Anvar o'g'li" }),
      ],
      [],
    );
    expect(inFile.toCreate).toHaveLength(1);
    expect(inFile.duplicatesInFile).toBe(1);
  });

  it('lists every duplicate row: which existing patient, or which earlier row of the file', () => {
    const result = dedupe(
      [draft({ phone: '+998901234567' }), draft({ lastName: 'Karimova', firstName: 'Dilnoza' }), draft({ birthYear: 1990 }), draft({ lastName: 'Sobirov', firstName: 'Jasur' })],
      [person({ lastName: 'Sobirov', firstName: 'Jasur', patientCode: 'P-000042' })],
    );
    expect(result.duplicates).toEqual([
      { index: 2, inFileOf: 0 },
      { index: 3, patientCode: 'P-000042' },
    ]);
  });
});

describe('duplicateRowErrors', () => {
  it('row numbers with "bazada bor" / "faylda takror", sorted by row', () => {
    const errors = duplicateRowErrors(
      [
        { index: 3, patientCode: 'P-000042' },
        { index: 2, inFileOf: 0 },
      ],
      [4, 5, 7, 9],
    );
    expect(errors).toEqual([
      { row: 7, message: 'Faylda takror — 4-qator bilan birlashtirildi' },
      { row: 9, message: 'Bazada bor (P-000042) — qo‘shilmaydi' },
    ]);
  });
});
