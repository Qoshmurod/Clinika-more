/**
 * In-memory fixture files for the table reader tests (no binary fixtures are committed).
 * Excluded from the production build (tsconfig.build.json).
 */
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { createDeflateRaw } from 'zlib';

export type FixtureCell = string | number | { serial: number; format: string };

/** A one-sheet workbook; `{ serial, format }` cells become real Excel date cells. */
export const xlsxBuffer = (
  rows: FixtureCell[][],
  options: { bookType?: 'xlsx' | 'biff8'; merges?: XLSX.Range[] } = {},
): Buffer => {
  const sheet = XLSX.utils.aoa_to_sheet(rows.map((row) => row.map((cell) => (typeof cell === 'object' ? cell.serial : cell))));
  rows.forEach((row, r) =>
    row.forEach((cell, c) => {
      if (typeof cell === 'object') sheet[XLSX.utils.encode_cell({ r, c })].z = cell.format;
    }),
  );
  if (options.merges) sheet['!merges'] = options.merges;
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Sheet1');
  return XLSX.write(book, { type: 'buffer', bookType: options.bookType ?? 'xlsx' }) as Buffer;
};

const escapeXml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface DocxCell {
  text: string;
  colSpan?: number;
  /** 'restart' starts a vertical merge, 'continue' is a covered cell below it. */
  vMerge?: 'restart' | 'continue';
  /** A table nested inside this cell (after its text). */
  nested?: DocxRows;
}
export type DocxRows = (string | DocxCell)[][];

const tableXml = (rows: DocxRows): string => {
  const cell = (input: string | DocxCell): string => {
    const c = typeof input === 'string' ? { text: input } : input;
    const props = [
      c.colSpan ? `<w:gridSpan w:val="${c.colSpan}"/>` : '',
      c.vMerge === 'restart' ? '<w:vMerge w:val="restart"/>' : c.vMerge === 'continue' ? '<w:vMerge/>' : '',
    ].join('');
    const run = c.text ? `<w:r><w:t xml:space="preserve">${escapeXml(c.text)}</w:t></w:r>` : '';
    return `<w:tc>${props ? `<w:tcPr>${props}</w:tcPr>` : ''}<w:p>${run}</w:p>${c.nested ? `${tableXml(c.nested)}<w:p/>` : ''}</w:tc>`;
  };
  return `<w:tbl>${rows.map((row) => `<w:tr>${row.map(cell).join('')}</w:tr>`).join('')}</w:tbl>`;
};

/** Minimal .docx (word/document.xml only) with one table. */
export const docxBuffer = (rows: DocxRows, paragraph = 'Ro‘yxat'): Promise<Buffer> => docxTablesBuffer([rows], paragraph);

/** Minimal .docx with several tables, a paragraph between them. */
export const docxTablesBuffer = async (tables: DocxRows[], paragraph = 'Ro‘yxat'): Promise<Buffer> => {
  const table = tables.map((rows) => `${tableXml(rows)}<w:p><w:r><w:t>—</w:t></w:r></w:p>`).join('');
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      `<w:p><w:r><w:t>${escapeXml(paragraph)}</w:t></w:r></w:p>${table}</w:body></w:document>`,
  );
  return zip.generateAsync({ type: 'nodebuffer' });
};

/** A zip whose entries are given as text (stored or deflated). */
export const zipBuffer = (entries: Record<string, string>): Promise<Buffer> => {
  const zip = new JSZip();
  for (const [name, text] of Object.entries(entries)) zip.file(name, text);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
};

const u16 = (v: number): Buffer => {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(v);
  return b;
};
const u32 = (v: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v >>> 0);
  return b;
};

/** Raw deflate of `megabytes` MB of zeros, streamed (the test process never holds the inflated bytes). */
export const deflatedZeros = (megabytes: number): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const deflate = createDeflateRaw({ level: 9 });
    const out: Buffer[] = [];
    deflate.on('data', (c: Buffer) => out.push(c));
    deflate.on('end', () => resolve(Buffer.concat(out)));
    deflate.on('error', reject);
    const chunk = Buffer.alloc(4 * 1024 * 1024);
    for (let i = 0; i < megabytes / 4; i++) deflate.write(chunk);
    deflate.end();
  });

/**
 * A hand-built zip whose headers LIE: every deflated entry declares 0 uncompressed bytes and a 0 CRC
 * (the shape of a decompression bomb that defeats declared-size checks).
 */
export const lyingZip = (entries: { name: string; data: Buffer; method: 0 | 8 }[], comment = ''): Buffer => {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name);
    const size = e.method === 0 ? e.data.length : 0;
    const local = Buffer.concat([u32(0x04034b50), u16(20), u16(0), u16(e.method), u16(0), u16(0), u32(0), u32(e.data.length), u32(size), u16(name.length), u16(0), name, e.data]);
    centrals.push(Buffer.concat([u32(0x02014b50), u16(20), u16(20), u16(0), u16(e.method), u16(0), u16(0), u32(0), u32(e.data.length), u32(size), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), name]));
    locals.push(local);
    offset += local.length;
  }
  const central = Buffer.concat(centrals);
  const note = Buffer.from(comment);
  const end = Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(central.length), u32(offset), u16(note.length), note]);
  return Buffer.concat([...locals, central, end]);
};
