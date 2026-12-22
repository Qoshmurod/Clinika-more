import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { deflatedZeros, docxBuffer, docxTablesBuffer, lyingZip, xlsxBuffer, zipBuffer } from './__fixtures__/generators';
import { detectColumns } from './column-detector';
import { PARSER_LIMITS, readSheets, readTableRows } from './table-reader';

const responseOf = async (promise: Promise<unknown>): Promise<{ code?: string; message?: string } | string> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof BadRequestException) return error.getResponse() as { code?: string; message?: string };
    throw error;
  }
  throw new Error('expected a 400');
};

describe('readTableRows', () => {
  it('xlsx: merged title, empty rows, header on row 3, date cells and long numbers as text', async () => {
    const buffer = xlsxBuffer(
      [
        ['Xodimlar ro‘yxati', '', '', ''],
        [],
        ['№', 'F.I.O', 'Tug‘ilgan sana', 'Telefon'],
        [1, 'Aliyev Anvar Karimovich', { serial: 32649, format: 'm/d/yy' }, 998901234567],
        [],
        [2, 'Karimova Dilnoza', { serial: 31048, format: 'dd.mm.yyyy' }, 901234567],
      ],
      { merges: [{ s: { r: 0, c: 0 }, e: { r: 0, c: 3 } }] },
    );
    const rows = await readTableRows(buffer, 'Ro‘yxat.XLSX');
    expect(rows).toEqual([
      ['Xodimlar ro‘yxati', '', '', ''],
      ['№', 'F.I.O', 'Tug‘ilgan sana', 'Telefon'],
      ['1', 'Aliyev Anvar Karimovich', '1989-05-21', '998901234567'],
      ['2', 'Karimova Dilnoza', '1985-01-01', '901234567'],
    ]);
    expect(rows.map((r) => r.sourceRow)).toEqual([1, 3, 4, 6]);
    expect(detectColumns(rows).headerIndex).toBe(1);
  });

  it('xls (BIFF8) is read the same way', async () => {
    const rows = await readTableRows(xlsxBuffer([['F.I.O'], ['Aliyev Anvar']], { bookType: 'biff8' }), 'list.xls');
    expect(rows).toEqual([['F.I.O'], ['Aliyev Anvar']]);
  });

  it('csv: utf-8 with BOM and ";" separator, values stay text', async () => {
    const csv = Buffer.from('﻿F.I.O;Telefon;Sana\nАлиев Анвар;901234567;21.05.1990\n;;\nO‘tkir Karimov;"90 123 45 67";1985\n', 'utf8');
    expect(await readTableRows(csv, 'clients.csv')).toEqual([
      ['F.I.O', 'Telefon', 'Sana'],
      ['Алиев Анвар', '901234567', '21.05.1990'],
      ['O‘tkir Karimov', '90 123 45 67', '1985'],
    ]);
  });

  it('csv: windows-1251 fallback', async () => {
    // "ФИО,Тел\nИванов Иван,901" in cp1251
    const cp1251 = Buffer.from([0xd4, 0xc8, 0xce, 0x2c, 0xd2, 0xe5, 0xeb, 0x0a, 0xc8, 0xe2, 0xe0, 0xed, 0xee, 0xe2, 0x20, 0xc8, 0xe2, 0xe0, 0xed, 0x2c, 0x39, 0x30, 0x31]);
    expect(await readTableRows(cp1251, 'a.csv')).toEqual([
      ['ФИО', 'Тел'],
      ['Иванов Иван', '901'],
    ]);
  });

  it('docx: table rows, colspan and vertical merges keep columns aligned', async () => {
    const buffer = await docxBuffer([
      [{ text: 'Ro‘yxat & "Artel"', colSpan: 3 }],
      ['№', 'F.I.O', 'Lavozim'],
      ['1', 'Aliyev Anvar', { text: 'Hisobchi', vMerge: 'restart' }],
      ['2', 'Каримова Дилноза', { text: '', vMerge: 'continue' }],
      ['', '', ''],
      ['3', 'Sobirov Jasur', 'Haydovchi'],
    ]);
    const rows = await readTableRows(buffer, 'clients.docx');
    expect(rows).toEqual([
      ['Ro‘yxat & "Artel"', '', ''],
      ['№', 'F.I.O', 'Lavozim'],
      ['1', 'Aliyev Anvar', 'Hisobchi'],
      ['2', 'Каримова Дилноза', ''],
      ['3', 'Sobirov Jasur', 'Haydovchi'],
    ]);
  });

  it('docx without a table → 400', async () => {
    await expect(readTableRows(await docxBuffer([]), 'empty.docx')).rejects.toThrow(BadRequestException);
  });

  it('.doc → 400 asking for .docx / Excel', async () => {
    await expect(readTableRows(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), 'old.doc')).rejects.toThrow('.docx');
  });

  it('unsupported extension or broken file → 400', async () => {
    await expect(readTableRows(Buffer.from('x'), 'list.pdf')).rejects.toThrow(BadRequestException);
    await expect(readTableRows(Buffer.from('PK\u0003\u0004 broken zip'), 'list.xlsx')).rejects.toThrow(BadRequestException);
  });

  it('docx: only the table holding the list is read; a nested table neither leaks in nor cuts rows', async () => {
    const buffer = await docxTablesBuffer([
      [
        ['Shartnoma № 5', ''],
        ['Sana', '01.01.2026'],
      ],
      [
        ['№', 'F.I.O', 'Lavozim'],
        ['1', 'Aliyev Anvar', { text: 'Hisobchi', nested: [['ichki', 'jadval']] }],
        ['2', 'Karimova Dilnoza', 'Kotiba'],
      ],
    ]);
    expect(await readTableRows(buffer, 'clients.docx')).toEqual([
      ['№', 'F.I.O', 'Lavozim'],
      ['1', 'Aliyev Anvar', 'Hisobchi'],
      ['2', 'Karimova Dilnoza', 'Kotiba'],
    ]);
  });

  it('csv: CR-only line ends ("CSV (Macintosh)") and quoted delimiters inside a cell', async () => {
    const cr = ['F.I.O,Telefon,Lavozim', ...Array.from({ length: 150 }, (_, i) => `Aliyev Anvar${i},90123${i},Hisobchi`)].join('\r');
    expect(await readTableRows(Buffer.from(cr), 'mac.csv')).toHaveLength(151);
    const quoted = `F.I.O,Manzil\n"Aliyev Anvar","${'a,'.repeat(210)}"\n`;
    expect(await readTableRows(Buffer.from(quoted), 'q.csv')).toEqual([['F.I.O', 'Manzil'], ['Aliyev Anvar', 'a,'.repeat(210)]]);
  });

  it('NUL characters are dropped from every cell (PostgreSQL text rejects 0x00) — csv after the first 4 KB, xlsx, docx', async () => {
    const noNul = (rows: string[][]): boolean => rows.every((r) => r.every((c) => !c.includes('\u0000')));
    const filler = Array.from({ length: 200 }, (_, i) => `Toldiruvchi${i} Ism,9012${i}`).join('\n');
    const csv = Buffer.from(`F.I.O,Telefon\n${filler}\nAli\u0000yev Anvar,90\u0000123\n`, 'utf8');
    expect(csv.indexOf(0)).toBeGreaterThan(4096);
    const csvRows = await readTableRows(csv, 'nul.csv');
    expect(csvRows[csvRows.length - 1]).toEqual(['Aliyev Anvar', '90123']);
    expect(noNul(csvRows)).toBe(true);

    const xlsxRows = await readTableRows(xlsxBuffer([['F.I.O', 'Telefon'], ['Ali\u0000yev Anvar', '90\u0000123']]), 'nul.xlsx');
    expect(xlsxRows).toEqual([['F.I.O', 'Telefon'], ['Aliyev Anvar', '90123']]);

    const docxRows = await readTableRows(await docxBuffer([['F.I.O', 'Telefon'], ['Ali\u0000yev Anvar', '90\u0000123']]), 'nul.docx');
    expect(docxRows).toEqual([['F.I.O', 'Telefon'], ['Aliyev Anvar', '90123']]);
  });

  it('csv: a field longer than 10 000 characters → 400 FILE_TOO_COMPLEX naming the record (message + details.row)', async () => {
    const csv = Buffer.from(`F.I.O,Telefon\nAliyev Anvar,901\n"Karimova Dilnoza,902\n${'Ism Familiya,904\n'.repeat(800)}`, 'utf8');
    const res = (await responseOf(readTableRows(csv, 'quote.csv'))) as { code?: string; message?: string; details?: { row?: number } };
    expect(res.code).toBe('FILE_TOO_COMPLEX');
    expect(res.message).toContain('3-qatorda');
    expect(res.details).toEqual({ row: 3 });
  });

  it('a file with no data → 400', async () => {
    await expect(readTableRows(Buffer.from('\n;;\n'), 'empty.csv')).rejects.toThrow(BadRequestException);
  });
});


describe('readTableRows resource limits', () => {
  it('a small high-ratio xlsx (zip bomb) → 400 FILE_TOO_COMPLEX before parsing', async () => {
    const bomb = await zipBuffer({ '[Content_Types].xml': '<Types/>', 'xl/worksheets/sheet1.xml': ' '.repeat(41 * 1024 * 1024) });
    expect(bomb.length).toBeLessThan(200 * 1024);
    expect(await responseOf(readTableRows(bomb, 'bomb.xlsx'))).toMatchObject({ code: 'FILE_TOO_COMPLEX' });
  });

  it('a zip with more than 500 entries → 400 FILE_TOO_COMPLEX', async () => {
    const entries = Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`xl/media/${i}.xml`, 'x']));
    expect(await responseOf(readTableRows(await zipBuffer(entries), 'many.docx'))).toMatchObject({ code: 'FILE_TOO_COMPLEX' });
  });

  it.each(['xlsx', 'docx'])('a lying-size %s bomb (declares 0 bytes, inflates to 200 MB) → 400 FILE_TOO_COMPLEX, RSS stays low', async (ext) => {
    const bomb = lyingZip([
      { name: '[Content_Types].xml', data: Buffer.from('<Types/>'), method: 0 },
      { name: ext === 'xlsx' ? 'xl/worksheets/sheet1.xml' : 'word/document.xml', data: await deflatedZeros(200), method: 8 },
    ]);
    const peakDelta = async (run: () => Promise<unknown>): Promise<{ delta: number; result: unknown }> => {
      const base = process.memoryUsage().rss;
      let peak = base;
      const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 5);
      const result = await run().catch((e: unknown) => e);
      clearInterval(timer);
      return { delta: (peak - base) / 1024 / 1024, result };
    };
    // the worker itself (ts-node under jest) costs memory too: measure a normal file first
    const normal = await peakDelta(() => readTableRows(xlsxBuffer([['F.I.O'], ['Aliyev Anvar']]), 'n.xlsx'));
    const attack = await peakDelta(() => readTableRows(bomb, `bomb.${ext}`));
    expect(attack.result).toBeInstanceOf(BadRequestException);
    expect((attack.result as BadRequestException).getResponse()).toMatchObject({ code: 'FILE_TOO_COMPLEX' });
    expect(attack.delta - normal.delta).toBeLessThan(100);
  }, 60_000);

  it('ZIP64, trailing bytes and a truncated archive → 400 without hanging; an end-record comment is fine', async () => {
    const normal = xlsxBuffer([['F.I.O'], ['Aliyev Anvar']]);
    const zip64 = Buffer.from(normal);
    zip64.writeUInt16LE(0xffff, zip64.length - 22 + 10);
    zip64.writeUInt16LE(0xffff, zip64.length - 22 + 8);
    expect(await responseOf(readTableRows(zip64, 'a.xlsx'))).toMatchObject({ code: 'FILE_TOO_COMPLEX' });
    const trailing = Buffer.concat([normal, Buffer.from('junk')]);
    expect(await responseOf(readTableRows(trailing, 'a.xlsx'))).toMatchObject({ message: expect.stringContaining('o‘qib bo‘lmadi') });
    for (const cut of [normal.length - 1, Math.floor(normal.length / 2), 100]) {
      expect(await responseOf(readTableRows(normal.subarray(0, cut), 'a.xlsx'))).toBeDefined();
    }
    const note = Buffer.from('PK\u0005\u0006 a comment that looks like an end record');
    const commented = Buffer.concat([normal, note]);
    commented.writeUInt16LE(note.length, normal.length - 22 + 20);
    expect(await readTableRows(commented, 'a.xlsx')).toEqual([['F.I.O'], ['Aliyev Anvar']]);
  }, 60_000);

  it('500 entries pointing at one shared data stream → 400 FILE_TOO_COMPLEX before anything is inflated', async () => {
    const one = lyingZip([{ name: 'a', data: Buffer.from([0x03, 0x00]), method: 8 }]);
    // rebuild: 500 directory entries, every one at local offset 0
    const local = one.subarray(0, one.readUInt32LE(one.length - 22 + 16));
    const cd = one.subarray(local.length, one.length - 22);
    const cds = Array.from({ length: 500 }, (_, i) => {
      const name = Buffer.from(`e${i}`);
      const entry = Buffer.concat([cd.subarray(0, 46), name]);
      entry.writeUInt16LE(name.length, 28);
      return entry;
    });
    const dir = Buffer.concat(cds);
    const end = Buffer.from(one.subarray(one.length - 22));
    end.writeUInt16LE(500, 8);
    end.writeUInt16LE(500, 10);
    end.writeUInt32LE(dir.length, 12);
    end.writeUInt32LE(local.length, 16);
    const zip = Buffer.concat([local, dir, end]);
    expect(await responseOf(readTableRows(zip, 'a.xlsx'))).toMatchObject({ code: 'FILE_TOO_COMPLEX' });
  });

  it('.xls must be a real Excel 97–2003 compound file (a zip renamed to .xls → 400)', async () => {
    expect(await responseOf(readTableRows(xlsxBuffer([['F.I.O'], ['Aliyev Anvar']]), 'a.xls'))).toMatchObject({
      message: expect.stringContaining('o‘qib bo‘lmadi'),
    });
  });

  it('xlsx: "" formula results and formatted empty cells below the list do not count as rows', async () => {
    const zip = await JSZip.loadAsync(xlsxBuffer([['F.I.O', 'Telefon', 'X'], ['Aliyev Anvar', '901234567', ''], ['Karimova Dilnoza', '', '']]));
    const xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    const filler = Array.from({ length: 5990 }, (_, i) => `<row r="${i + 11}"><c r="A${i + 11}" s="0"/><c r="C${i + 11}" t="str"><f>IF(A1="","",1)</f><v></v></c></row>`).join('');
    zip.file('xl/worksheets/sheet1.xml', xml.replace('</sheetData>', `${filler}</sheetData>`).replace(/<dimension ref="[^"]*"/, '<dimension ref="A1:C6000"'));
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    expect(await readTableRows(buffer, 'a.xlsx', { maxRows: 5000 })).toHaveLength(3);
  });

  it('a stray-quote CSV with 7000 wide rows → 400 FILE_TOO_COMPLEX quickly, RSS stays low', async () => {
    const csv = Buffer.from('F.I.O,Tel"efon\n' + `Aliyev Anvar${',x'.repeat(1000)}\n`.repeat(7000));
    const base = process.memoryUsage().rss;
    let peak = base;
    const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 5);
    const started = Date.now();
    const response = await responseOf(readTableRows(csv, 'a.csv'));
    clearInterval(timer);
    expect(response).toMatchObject({ code: 'FILE_TOO_COMPLEX' });
    expect(Date.now() - started).toBeLessThan(10_000);
    expect((peak - base) / 1024 / 1024).toBeLessThan(250);
  }, 30_000);

  it('csv "\\r\\r\\n" line ends: 3000 rows under maxRows 5000 → all read', async () => {
    const csv = Buffer.from(`F.I.O,Telefon\r\r\n${Array.from({ length: 3000 }, (_, i) => `Aliyev Anvar${i},90123${i}`).join('\r\r\n')}\r\r\n`);
    expect(await readTableRows(csv, 'a.csv', { maxRows: 5000 })).toHaveLength(3001);
  });

  it('a CSV "sep=x" line is honoured by the scan (300 x-separated cells → 400)', async () => {
    const csv = Buffer.from(`sep=x\nF.I.Ox${'Telefonx'.repeat(300)}\n`);
    expect(await responseOf(readTableRows(csv, 'sep.csv'))).toMatchObject({ code: 'FILE_TOO_COMPLEX' });
  });

  it('one parser at a time, 4 waiting: of 8 parallel uploads 3 get 503 PARSER_BUSY', async () => {
    expect(PARSER_LIMITS).toMatchObject({ PARALLEL: 1, QUEUE: 4, RESOURCE: { maxOldGenerationSizeMb: 256 } });
    const file = xlsxBuffer([['F.I.O'], ['Aliyev Anvar']]);
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => readTableRows(file, 'a.xlsx')));
    const busy = results.filter((r) => r.status === 'rejected' && r.reason instanceof ServiceUnavailableException);
    expect(busy).toHaveLength(3);
    expect((busy[0] as PromiseRejectedResult).reason.getResponse()).toMatchObject({ code: 'PARSER_BUSY' });
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5);
  }, 60_000);

  it('a wide CSV: a value beyond 200 cells → 400 FILE_TOO_COMPLEX; trailing empty cells beyond 200 are ignored', async () => {
    const wide = Buffer.from(`F.I.O${','.repeat(201)}x\nAliyev Anvar\n`);
    expect(await responseOf(readTableRows(wide, 'wide.csv'))).toMatchObject({ code: 'FILE_TOO_COMPLEX' });
    const trailing = Buffer.from(`F.I.O,Telefon${','.repeat(300)}\nAliyev Anvar,901${','.repeat(250)}\n`);
    const rows = await readTableRows(trailing, 'trailing.csv');
    expect(rows.map((r) => r.slice(0, 2))).toEqual([['F.I.O', 'Telefon'], ['Aliyev Anvar', '901']]);
    expect(rows[0].length).toBeLessThanOrEqual(200);
  });

  it('only the first sheet is parsed: other sheets with 1.2 M cells cost nothing', async () => {
    const book = XLSX.utils.book_new();
    for (const name of ['Royxat', 'Hisobot', 'Arxiv']) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['F.I.O'], ['Aliyev Anvar']]), name);
    const zip = await JSZip.loadAsync(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
    const row = `<row>${'<c><v>7</v></c>'.repeat(20)}</row>`;
    const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${row.repeat(30_000)}</sheetData></worksheet>`;
    zip.file('xl/worksheets/sheet2.xml', sheet);
    zip.file('xl/worksheets/sheet3.xml', sheet);
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    const started = Date.now();
    expect(await readTableRows(buffer, 'a.xlsx')).toEqual([['F.I.O'], ['Aliyev Anvar']]);
    expect(Date.now() - started).toBeLessThan(2_500);
  }, 30_000);

  it('a CSV with too many cells → 400 FILE_TOO_COMPLEX', async () => {
    const line = `Aliyev Anvar${',x'.repeat(99)}\n`;
    expect(await responseOf(readTableRows(Buffer.from(line.repeat(10_001)), 'big.csv'))).toMatchObject({ code: 'FILE_TOO_COMPLEX' });
  });

  it('a declared used range does not count: 3 rows with <dimension A1:B6000> under maxRows 5000 are read', async () => {
    const sheet = XLSX.utils.aoa_to_sheet([['F.I.O', 'Telefon'], ['Aliyev Anvar', '901234567'], ['Karimova Dilnoza', '']]);
    sheet['!ref'] = 'A1:B6000';
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'S');
    const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    expect(await readTableRows(buffer, 'a.xlsx', { maxRows: 5000 })).toHaveLength(3);
  });

  it('no <dimension>: 45 rows under maxRows 5 → 400, never a silent cut', async () => {
    const rows = [['F.I.O'], ...Array.from({ length: 45 }, (_, i) => (i === 8 ? [] : [`Aliyev Anvar${i}`]))];
    const zip = await JSZip.loadAsync(xlsxBuffer(rows));
    const xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    zip.file('xl/worksheets/sheet1.xml', xml.replace(/<dimension[^>]*\/>/, ''));
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    expect(await responseOf(readTableRows(buffer, 'a.xlsx', { maxRows: 5 }))).toMatchObject({ message: 'Jadvalda 5 tadan ortiq qator bor' });
  });

  it('maxRows: more rows than allowed → 400 before the rest is read (xlsx and csv)', async () => {
    const rows = [['F.I.O'], ...Array.from({ length: 40 }, (_, i) => [`Aliyev Anvar${i}`])];
    const tooMany = { message: 'Jadvalda 5 tadan ortiq qator bor' };
    expect(await responseOf(readTableRows(xlsxBuffer(rows), 'a.xlsx', { maxRows: 5 }))).toMatchObject(tooMany);
    expect(await responseOf(readTableRows(Buffer.from(rows.map((r) => r[0]).join('\n')), 'a.csv', { maxRows: 5 }))).toMatchObject(tooMany);
    expect(await readTableRows(xlsxBuffer(rows), 'a.xlsx', { maxRows: 40 })).toHaveLength(41);
  });

  it('a parse that does not finish in time → 400 FILE_TOO_COMPLEX (worker terminated)', async () => {
    const normal = xlsxBuffer([['F.I.O'], ['Aliyev Anvar']]);
    expect(await responseOf(readTableRows(normal, 'a.xlsx', { timeoutMs: 1 }))).toMatchObject({ code: 'FILE_TOO_COMPLEX' });
    expect(await readTableRows(normal, 'a.xlsx')).toEqual([['F.I.O'], ['Aliyev Anvar']]);
  });
});

describe('readTableRows cell text limits (shared strings must not multiply across the worker boundary)', () => {
  /** One shared string (bookSST) referenced by every data cell: a small file, a huge table once cells are copied. */
  const sharedStringBook = (text: string, rows: number, cols: number): Buffer => {
    const aoa: string[][] = [['Familiya', 'Ism', 'Telefon', 'Lavozim', 'Izoh'].slice(0, cols)];
    for (let r = 0; r < rows; r++) aoa.push(Array.from({ length: cols }, () => text));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(aoa), 'S');
    return XLSX.write(book, { type: 'buffer', bookType: 'xlsx', bookSST: true, compression: true }) as Buffer;
  };
  const heapGrowth = async (run: () => Promise<unknown>): Promise<{ mb: number; result: unknown }> => {
    const base = process.memoryUsage().heapUsed;
    let peak = base;
    const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().heapUsed)), 2);
    const result = await run().catch((e: unknown) => e);
    peak = Math.max(peak, process.memoryUsage().heapUsed);
    clearInterval(timer);
    return { mb: (peak - base) / 1024 / 1024, result };
  };

  it('one 20 000-character shared string in 20 000 cells → 400 FILE_TOO_COMPLEX naming the row; main heap grows < 100 MB', async () => {
    const buffer = sharedStringBook('A'.repeat(20_000), 4_000, 5);
    expect(buffer.length).toBeLessThan(300 * 1024);
    const { mb, result } = await heapGrowth(() => readTableRows(buffer, 'amp.xlsx', { maxRows: 5000 }));
    expect(result).toBeInstanceOf(BadRequestException);
    expect((result as BadRequestException).getResponse()).toMatchObject({ code: 'FILE_TOO_COMPLEX', details: { row: 2 } });
    expect(mb).toBeLessThan(100);
  }, 60_000);

  it('cells under 2 000 characters but more than 16 M characters in the table → 400 FILE_TOO_COMPLEX; main heap grows < 100 MB', async () => {
    const buffer = sharedStringBook('A'.repeat(1_900), 4_000, 5);
    const { mb, result } = await heapGrowth(() => readTableRows(buffer, 'amp.xlsx', { maxRows: 5000 }));
    expect(result).toBeInstanceOf(BadRequestException);
    expect((result as BadRequestException).getResponse()).toMatchObject({ code: 'FILE_TOO_COMPLEX', message: expect.stringContaining('16000000') });
    expect(mb).toBeLessThan(100);
  }, 60_000);

  // .xls goes through the same sheet reader as .xlsx (SheetJS cannot write a BIFF8 string over 255 characters)
  it('a cell longer than 2 000 characters → 400 FILE_TOO_COMPLEX naming its row in csv, xlsx and docx; 2 000 is fine', async () => {
    const long = 'a'.repeat(2_001);
    const csv = await responseOf(readTableRows(Buffer.from(`F.I.O,Izoh\nAliyev Anvar,x\nKarimova Dilnoza,${long}\n`), 'a.csv'));
    expect(csv).toMatchObject({ code: 'FILE_TOO_COMPLEX', details: { row: 3 }, message: expect.stringContaining('3-qatorda 2000 belgidan uzun katak') });
    const xlsx = await responseOf(readTableRows(xlsxBuffer([['F.I.O', 'Izoh'], ['Aliyev Anvar', 'x'], ['Karimova Dilnoza', 'y'], ['Sobirov Jasur', long]]), 'a.xlsx'));
    expect(xlsx).toMatchObject({ code: 'FILE_TOO_COMPLEX', details: { row: 4 } });
    const docx = await responseOf(readTableRows(await docxBuffer([['F.I.O', 'Izoh'], ['Aliyev Anvar', long]]), 'a.docx'));
    expect(docx).toMatchObject({ code: 'FILE_TOO_COMPLEX', details: { row: 2 } });
    expect(await readTableRows(xlsxBuffer([['F.I.O', 'Izoh'], ['Aliyev Anvar', 'b'.repeat(2_000)]]), 'a.xlsx')).toHaveLength(2);
  }, 60_000);
});

describe('readSheets', () => {
  const book = (sheets: Record<string, string[][]>, type: 'xlsx' | 'biff8' = 'xlsx'): Buffer => {
    const wb = XLSX.utils.book_new();
    for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
    return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: type }));
  };

  it('reads every sheet with its name (xlsx and xls); empty sheets are dropped', async () => {
    const sheets = { 'материал сарфи меъёри': [['Перечень', 'Количество'], ['Вата', '0,001']], Пусто: [], Ян: [['Ср. эндо', '0.045']] };
    for (const [type, name] of [['xlsx', 'n.xlsx'], ['biff8', 'n.xls']] as const) {
      const out = await readSheets(book(sheets, type), name);
      expect(out.map((s) => s.name)).toEqual(['материал сарфи меъёри', 'Ян']);
      expect(out[0].rows[1]).toEqual(['Вата', '0,001']);
      expect((out[0].rows[1] as { sourceRow?: number }).sourceRow).toBe(2);
    }
  });

  it('only spreadsheets; more than 40 sheets → 400', async () => {
    await expect(readSheets(Buffer.from('a;b'), 'n.csv')).rejects.toBeInstanceOf(BadRequestException);
    const many = Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`S${i}`, [['x']]]));
    expect(await responseOf(readSheets(book(many), 'n.xlsx'))).toMatchObject({ code: 'FILE_TOO_COMPLEX' });
  });
});
