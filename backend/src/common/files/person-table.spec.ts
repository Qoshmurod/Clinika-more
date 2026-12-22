import { BadRequestException } from '@nestjs/common';
import { docxTablesBuffer, xlsxBuffer } from './__fixtures__/generators';
import { readPersonTable } from './person-table';

const NO_HEADER = 'o‘tkazib yuborildi — unda F.I.O ustuni sarlavhasi topilmadi';

describe('readPersonTable — Word documents with several tables', () => {
  it('department tables with differently worded headers are all read (each with its own columns)', async () => {
    const buffer = await docxTablesBuffer([
      [['№', 'F.I.O', 'Lavozim'], ['1', 'Aliyev Anvar Karimovich', 'Haydovchi'], ['2', 'Karimova Dilnoza', 'Hisobchi']],
      [['№', 'F.I.Sh', 'Lavozimi', 'Telefon'], ['1', 'Sobirov Bekzod', 'Qorovul', '901234567'], ['2', 'Tursunov Jasur', 'Oshpaz', '907654321']],
    ]);
    const table = await readPersonTable(buffer, 'list.docx');
    expect(table.drafts.map((d) => [d.lastName, d.position, d.phone])).toEqual([
      ['Aliyev', 'Haydovchi', null],
      ['Karimova', 'Hisobchi', null],
      ['Sobirov', 'Qorovul', '+998901234567'],
      ['Tursunov', 'Oshpaz', '+998907654321'],
    ]);
    expect(table.total).toBe(4);
    expect(table.draftRows).toEqual([2, 3, 5, 6]);
    expect(table.errors).toEqual([]);
    expect(table.columns).toEqual({ full: 'F.I.O', position: 'Lavozim', phone: 'Telefon' });
  });

  it('separate surname / name columns qualify too; a table without a person header is reported with its number and row count', async () => {
    const buffer = await docxTablesBuffer([
      [['№', 'F.I.O', 'Lavozim'], ['1', 'Aliyev Anvar', 'Hisobchi'], ['2', 'Karimova Dilnoza', 'Kotiba']],
      [['Familiyasi', 'Ismi', 'Telefon'], ['Sobirov', 'Jasur', '901234567']],
      [['Imzo', 'Sana'], ['Direktor', '01.01.2026']],
    ]);
    const table = await readPersonTable(buffer, 'x.docx');
    expect(table.drafts.map((d) => d.lastName)).toEqual(['Aliyev', 'Karimova', 'Sobirov']);
    expect(table.draftRows).toEqual([2, 3, 5]);
    expect(table.total).toBe(3);
    expect(table.errors).toEqual([{ row: 6, message: `3-jadval (2 qator) ${NO_HEADER}` }]);
  });

  it('a layout table before the list is reported, the list is read', async () => {
    const buffer = await docxTablesBuffer([
      [
        ['Shartnoma № 5', ''],
        ['Sana', '01.01.2026'],
      ],
      [['№', 'F.I.O', 'Lavozim'], ['1', 'Aliyev Anvar', 'Hisobchi'], ['2', 'Karimova Dilnoza', 'Kotiba']],
    ]);
    const table = await readPersonTable(buffer, 'clients.docx');
    expect(table.drafts.map((d) => d.lastName)).toEqual(['Aliyev', 'Karimova']);
    expect(table.errors).toEqual([{ row: 1, message: `1-jadval (2 qator) ${NO_HEADER}` }]);
  });

  it('a list split into several tables with the same header is merged', async () => {
    const buffer = await docxTablesBuffer([
      [['№', 'F.I.O', 'Lavozim'], ['1', 'Aliyev Anvar', 'Hisobchi'], ['2', 'Karimova Dilnoza', 'Kotiba']],
      [['№', 'F.I.O', 'Lavozim'], ['3', 'Sobirov Jasur', 'Haydovchi']],
    ]);
    const table = await readPersonTable(buffer, 'x.docx');
    expect(table.drafts.map((d) => d.lastName)).toEqual(['Aliyev', 'Karimova', 'Sobirov']);
    expect(table.draftRows).toEqual([2, 3, 5]);
  });

  it('without any person header the old rule stays: a headerless list of names is read', async () => {
    const buffer = await docxTablesBuffer([[['1', 'Aliyev Anvar'], ['2', 'Karimova Dilnoza']]]);
    const table = await readPersonTable(buffer, 'x.docx');
    expect(table.drafts.map((d) => d.lastName)).toEqual(['Aliyev', 'Karimova']);
    expect(table.errors).toEqual([]);
  });

  it('the merged tables obey the row budget of one file', async () => {
    const part = (from: number) => [['№', 'F.I.O'], ...Array.from({ length: 12 }, (_, i) => [String(from + i), `Aliyev Anvar${String.fromCharCode(97 + i)}`])];
    const buffer = await docxTablesBuffer([part(1), part(13)]);
    await expect(readPersonTable(buffer, 'x.docx', { maxRows: 1 })).rejects.toThrow('Jadvalda 1 tadan ortiq qator bor');
  });

  it('no table with a name column → 400', async () => {
    await expect(readPersonTable(await docxTablesBuffer([[['Imzo', 'Sana'], ['Direktor', '01.01.2026']]]), 'x.docx')).rejects.toThrow(BadRequestException);
  });

  it('spreadsheets are unchanged: one sheet, header found', async () => {
    const table = await readPersonTable(xlsxBuffer([['F.I.O', 'Telefon'], ['Aliyev Anvar', '901234567']]), 'a.xlsx');
    expect(table.drafts.map((d) => [d.lastName, d.phone])).toEqual([['Aliyev', '+998901234567']]);
    expect(table.columns).toEqual({ full: 'F.I.O', phone: 'Telefon' });
  });
});
