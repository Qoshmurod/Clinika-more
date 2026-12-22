import { parseCsv } from './csv-parser';
import { TableParseError } from './table-limits';

const cells = (text: string, maxRows = 20_000): string[][] => parseCsv(text, maxRows).map((r) => r.cells);
const errorOf = (fn: () => unknown): TableParseError => {
  try {
    fn();
  } catch (error) {
    if (error instanceof TableParseError) return error;
    throw error;
  }
  throw new Error('expected a TableParseError');
};

describe('parseCsv', () => {
  it('a quote is special only at the start of a field', () => {
    expect(cells('F.I.O,Tel"efon\nAliyev Anvar,90"1\n')).toEqual([
      ['F.I.O', 'Tel"efon'],
      ['Aliyev Anvar', '90"1'],
    ]);
  });

  it('quoted fields: "" escape, delimiters and line breaks inside', () => {
    const text = 'F.I.O,Manzil\n"Aliyev ""Anvar""","Toshkent,\nChilonzor"\r\nKarimova Dilnoza,x\n';
    const records = parseCsv(text, 100);
    expect(records.map((r) => r.cells)).toEqual([
      ['F.I.O', 'Manzil'],
      ['Aliyev "Anvar"', 'Toshkent,\nChilonzor'],
      ['Karimova Dilnoza', 'x'],
    ]);
    expect(records.map((r) => r.sourceRow)).toEqual([1, 2, 3]);
  });

  it('LF, CRLF and CR-only line ends; blank records are not returned but keep row numbers', () => {
    expect(cells('a,b\rc,d\r\ne,f\n')).toEqual([['a', 'b'], ['c', 'd'], ['e', 'f']]);
    const records = parseCsv('F.I.O\n\n\nAliyev Anvar\n', 100);
    expect(records.map((r) => [r.cells[0], r.sourceRow])).toEqual([['F.I.O', 1], ['Aliyev Anvar', 4]]);
  });

  it('"\\r\\r\\n" line ends: 3000 rows under maxRows 5000 are all read (blank records do not count)', () => {
    const text = `F.I.O,Telefon\r\r\n${Array.from({ length: 3000 }, (_, i) => `Aliyev Anvar${i},90123${i}`).join('\r\r\n')}\r\r\n`;
    expect(parseCsv(text, 5000)).toHaveLength(3001);
  });

  it('delimiter: a first line "sep=x" wins (and is skipped), else the most frequent of , ; tab |', () => {
    expect(cells('sep=;\nF.I.O;Tel,efon\nAliyev Anvar;901\n')).toEqual([['F.I.O', 'Tel,efon'], ['Aliyev Anvar', '901']]);
    expect(cells('F.I.O;Telefon;Lavozim\nAliyev, Anvar;901;x\n')).toEqual([['F.I.O', 'Telefon', 'Lavozim'], ['Aliyev, Anvar', '901', 'x']]);
    expect(cells('F.I.O\tTelefon\nAliyev Anvar\t901\n')).toEqual([['F.I.O', 'Telefon'], ['Aliyev Anvar', '901']]);
    expect(cells('Aliyev Anvar\n')).toEqual([['Aliyev Anvar']]);
  });

  it('limits while parsing: cells per row, field length, total cells, non-empty rows', () => {
    expect(errorOf(() => parseCsv(`F.I.O${',x'.repeat(200)}\n`, 100)).code).toBe('FILE_TOO_COMPLEX');
    expect(errorOf(() => parseCsv(`F.I.O\n"${'a'.repeat(10_001)}"\n`, 100)).code).toBe('FILE_TOO_COMPLEX');
    expect(errorOf(() => parseCsv(`F.I.O\n${'a'.repeat(10_001)}\n`, 100)).code).toBe('FILE_TOO_COMPLEX');
    expect(errorOf(() => parseCsv(`a${',x'.repeat(99)}\n`.repeat(10_001), 20_000)).code).toBe('FILE_TOO_COMPLEX');
    expect(errorOf(() => parseCsv('F.I.O\n' + 'Aliyev Anvar\n'.repeat(26), 5)).message).toBe('Jadvalda 5 tadan ortiq qator bor');
    expect(parseCsv('F.I.O\n' + 'Aliyev Anvar\n'.repeat(5) + ',,\n \n\n'.repeat(1000), 5)).toHaveLength(6);
  });

  it('a stray quote in the header no longer hides a huge file: the first wide row stops it', () => {
    const text = 'F.I.O,Tel"efon\n' + `Aliyev Anvar${',x'.repeat(1000)}\n`.repeat(7000);
    const started = Date.now();
    expect(errorOf(() => parseCsv(text, 20_000)).code).toBe('FILE_TOO_COMPLEX');
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('a field longer than 10 000 characters names its record, so an unbalanced quote can be found', () => {
    // record 4 opens a quote that is never closed (the quote in record 3 is not at a field start): the rest is one field
    const text = `F.I.O,Telefon\nAliyev Anvar,901\nKarimova "Dilnoza,902\n"Toshmatov, Ali,903\n${'Ism Familiya,904\n'.repeat(800)}`;
    const error = errorOf(() => parseCsv(text, 20_000));
    expect(error.code).toBe('FILE_TOO_COMPLEX');
    expect(error.message).toContain('4-qator');
    // a quoted field that spans lines counts as one record
    const multiLine = `F.I.O\n"a\nb"\n"${'x'.repeat(10_001)}"\n`;
    expect(errorOf(() => parseCsv(multiLine, 100)).message).toContain('3-qator');
    // an unquoted long field: its own record
    expect(errorOf(() => parseCsv(`F.I.O\nAliyev\n${'a'.repeat(10_001)}\n`, 100)).message).toContain('3-qator');
  });

  it('trailing empty cells beyond 200 are ignored; a value beyond 200 still fails', () => {
    const records = parseCsv(`F.I.O,Telefon${', '.repeat(500)}\nAliyev Anvar,901${','.repeat(10_000)}\n`, 100);
    expect(records.map((r) => r.cells.slice(0, 2))).toEqual([['F.I.O', 'Telefon'], ['Aliyev Anvar', '901']]);
    expect(Math.max(...records.map((r) => r.cells.length))).toBeLessThanOrEqual(200);
    expect(errorOf(() => parseCsv(`F.I.O${','.repeat(300)}x\n`, 100)).code).toBe('FILE_TOO_COMPLEX');
    expect(errorOf(() => parseCsv(`F.I.O${','.repeat(300)}"x"\n`, 100)).code).toBe('FILE_TOO_COMPLEX');
  });

  it('the 1 000 000-cell limit counts only cells of kept (non-empty) records', () => {
    const blankLines = `${','.repeat(150)}\n`.repeat(10_000); // 1.51 M empty cells, no record kept
    expect(parseCsv(`F.I.O\n${blankLines}Aliyev Anvar\n`, 100).map((r) => r.cells[0])).toEqual(['F.I.O', 'Aliyev Anvar']);
    expect(errorOf(() => parseCsv(`a${',x'.repeat(99)}\n`.repeat(10_001), 20_000)).code).toBe('FILE_TOO_COMPLEX');
  });

  it('an unterminated quoted field ends at the end of the file', () => {
    expect(cells('F.I.O\n"Aliyev Anvar')).toEqual([['F.I.O'], ['Aliyev Anvar']]);
  });
});
