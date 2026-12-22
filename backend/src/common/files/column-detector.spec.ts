import { BadRequestException } from '@nestjs/common';
import { columnLabels, dataRows, detectColumns } from './column-detector';

describe('detectColumns', () => {
  it('detects latin uz header (F.I.O, Telefon, Tug‘ilgan yili, Lavozim)', () => {
    const rows = [
      ['№', 'F.I.O', 'Telefon', 'Tug‘ilgan yili', 'Lavozim'],
      ['1', 'Aliyev Anvar Karimovich', '901234567', '1990', 'Hisobchi'],
    ];
    expect(detectColumns(rows)).toEqual({ headerIndex: 0, columns: { full: 1, phone: 2, birth: 3, position: 4 } });
  });

  it('detects header on row 3 with cyrillic FIO', () => {
    const rows = [
      ['"Artel Electronics" МЧЖ ходимлари рўйхати', '', '', ''],
      ['Шартнома № SH-2026/031', '', '', ''],
      ['№', 'Ф.И.О.', 'Телефон рақами', 'Туғилган санаси'],
      ['1', 'Каримова Дилноза Рустам қизи', '+998 90 123 45 67', '21.05.1990'],
    ];
    expect(detectColumns(rows)).toEqual({ headerIndex: 2, columns: { full: 1, phone: 2, birth: 3 } });
  });

  it('separate familiya/ism/sharif columns', () => {
    expect(detectColumns([['Familiyasi', 'Ismi', 'Otasining ismi', 'Jinsi', 'Manzili', 'Pasport seriyasi']]).columns).toEqual({
      last: 0,
      first: 1,
      middle: 2,
      gender: 3,
      address: 4,
      passport: 5,
    });
    expect(detectColumns([['Фамилияси', 'Исми', 'Шарифи', 'Лавозими']]).columns).toEqual({ last: 0, first: 1, middle: 2, position: 3 });
    expect(detectColumns([['Фамилия', 'Имя', 'Отчество', 'Пол', 'Дата рождения', 'Должность']]).columns).toEqual({
      last: 0,
      first: 1,
      middle: 2,
      gender: 3,
      birth: 4,
      position: 5,
    });
  });

  it('one column holding surname + name + patronymic is the full name', () => {
    expect(detectColumns([['T/r', 'Familiyasi, ismi, sharifi', 'Tel.']]).columns).toEqual({ full: 1, phone: 2 });
    expect(detectColumns([['Полное имя', 'Пол']]).columns).toEqual({ full: 0, gender: 1 });
  });

  it('prefers the row with more recognised columns over a title that mentions a name word', () => {
    const rows = [['Xodimlar F.I.O ro‘yxati'], ['F.I.O', 'Telefon', 'Lavozim'], ['Aliyev Anvar', '901234567', 'Hisobchi']];
    expect(detectColumns(rows).headerIndex).toBe(1);
  });

  it('no header → multi-word column becomes full name', () => {
    const rows = [
      ['1', 'Aliyev Anvar Karimovich', '901234567'],
      ['2', 'Karimova Dilnoza', ''],
      ['3', 'Sobirov Jasur', '911234567'],
    ];
    expect(detectColumns(rows)).toEqual({ headerIndex: -1, columns: { full: 1 } });
  });

  it.each(['Ismoilov Jasur', 'Ismatov Jasur', 'Исмоилов Жасур', 'Telmanov Bekzod', 'Yilmaz Ahmet', 'Namozov Akmal'])(
    'headerless list where a surname starts with Ism… keeps every row (%s)',
    (name) => {
      const rows = [
        ['1', 'Aliyev Anvar Karimovich', '90 123 45 67'],
        ['2', 'Karimova Dilnoza', ''],
        ['3', name, '91 234 56 78'],
        ['4', 'Sobirov Bekzod', ''],
      ];
      const detected = detectColumns(rows);
      expect(detected).toEqual({ headerIndex: -1, columns: { full: 1 } });
      expect(dataRows(rows, detected)).toHaveLength(4);
    },
  );

  it.each([
    'TO‘LIQ ISM-SHARIFI',
    'XODIMNING TO‘LIQ ISMI',
    'Bemorning Ism-Sharifi',
    'ПОЛНОЕ ИМЯ СОТРУДНИКА',
    'Employee Full Name',
    'ISM-SHARIFI',
    'F.I.Sh',
    'Familiyasi, ismi, sharifi',
  ])('qualified full-name header "%s" is a header', (h) => {
    const rows = [
      ['№', h, 'TELEFON'],
      ['1', 'Aliyev Anvar', '901234567'],
      ['2', 'Karimova Dilnoza', ''],
    ];
    expect(detectColumns(rows)).toEqual({ headerIndex: 0, columns: { full: 1, phone: 2 } });
  });

  it('a name cell that reads like a person is not a header', () => {
    const rows = [
      ['1', 'Ism Jasur Karimov', '901234567'],
      ['2', 'Karimova Dilnoza', ''],
      ['3', 'Sobirov Bekzod', ''],
    ];
    expect(detectColumns(rows)).toEqual({ headerIndex: -1, columns: { full: 1 } });
  });

  it('abbreviations: whole cell, first word or dotted inside a phrase; never a prefix of a name', () => {
    expect(detectColumns([['FIO', 'Tel']]).columns).toEqual({ full: 0, phone: 1 });
    expect(detectColumns([['Xodimning F.I.O.', 'Telefoni']]).columns).toEqual({ full: 0, phone: 1 });
    expect(detectColumns([['F. I. Sh.', 'Lavozimi']]).columns).toEqual({ full: 0, position: 1 });
    expect(detectColumns([['Fiorentino Marco'], ['Fioletov Ivan']])).toEqual({ headerIndex: -1, columns: { full: 0 } });
  });

  it('ignores fully empty rows', () => {
    const rows = [['', ''], ['F.I.O', 'Telefon'], ['', ''], ['Aliyev Anvar', '901234567'], [' ', ''], ['Karimova Dilnoza', '']];
    const detected = detectColumns(rows);
    expect(detected).toEqual({ headerIndex: 1, columns: { full: 0, phone: 1 } });
    expect(dataRows(rows, detected)).toEqual([
      ['Aliyev Anvar', '901234567'],
      ['Karimova Dilnoza', ''],
    ]);
  });

  it('no name column → 400', () => {
    expect(() => detectColumns([['Telefon', 'Summa'], ['901234567', '100']])).toThrow(BadRequestException);
    expect(() => detectColumns([])).toThrow('F.I.O ustuni topilmadi');
  });
});

describe('columnLabels', () => {
  it('header text per field, or the column number without a header', () => {
    expect(columnLabels([['F.I.O', 'Telefon']], { headerIndex: 0, columns: { full: 0, phone: 1 } })).toEqual({ full: 'F.I.O', phone: 'Telefon' });
    expect(columnLabels([['Aliyev Anvar']], { headerIndex: -1, columns: { full: 0 } })).toEqual({ full: '#1' });
  });
});
