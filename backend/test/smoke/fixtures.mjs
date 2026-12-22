// In-memory upload fixtures for the smoke scripts (no binary files in the repository).
import JSZip from 'jszip';
import * as XLSX from 'xlsx';

export const MIME = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  pdf: 'application/pdf',
  csv: 'text/csv',
  png: 'image/png',
  exe: 'application/x-msdownload',
};

/** One-sheet .xlsx from an array of rows. */
export function xlsxFile(rows, { merges } = {}) {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  if (merges) sheet['!merges'] = merges;
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Sheet1');
  return Buffer.from(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
}

/** CSV text → UTF-8 bytes. */
export const csvFile = (text) => Buffer.from(text, 'utf8');

const escapeXml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** One-sheet .xlsx whose data cells all reference ONE shared string (bookSST): tiny file, huge table once copied. */
export function xlsxSharedStringFile(text, rows, cols) {
  const aoa = [['Familiya', 'Ism', 'Telefon', 'Lavozim', 'Izoh'].slice(0, cols)];
  for (let r = 0; r < rows; r++) aoa.push(Array.from({ length: cols }, () => text));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(aoa), 'Sheet1');
  return Buffer.from(XLSX.write(book, { type: 'buffer', bookType: 'xlsx', bookSST: true, compression: true }));
}

/** Minimal .docx with one table (word/document.xml only — enough for mammoth / Word). */
export const docxFile = (rows, title = 'Ro‘yxat') => docxTablesFile([rows], title);

/** Minimal .docx with several tables, a paragraph between them. */
export async function docxTablesFile(tables, title = 'Ro‘yxat') {
  const cell = (text) => `<w:tc><w:p>${text === '' ? '' : `<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`}</w:p></w:tc>`;
  const table = tables
    .map((rows) => `<w:tbl>${rows.map((row) => `<w:tr>${row.map(cell).join('')}</w:tr>`).join('')}</w:tbl><w:p><w:r><w:t>—</w:t></w:r></w:p>`)
    .join('');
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
      `<w:p><w:r><w:t>${escapeXml(title)}</w:t></w:r></w:p>${table}</w:body></w:document>`,
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

/** A tiny but well-formed one-page PDF. */
export function pdfFile(text = 'Smoke') {
  const body = `BT /F1 12 Tf 50 750 Td (${text.replace(/[()\\]/g, '')}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((obj, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/** Legacy Word / Excel (OLE2 compound file header only). */
export const oleFile = () => Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(504)]);

/** A Windows executable header. */
export const exeFile = () => Buffer.concat([Buffer.from('MZ'), Buffer.alloc(126)]);

/** `{ field: value }` text fields + `{ field: { name, type, data } }` files → FormData. */
export function formData(fields = {}, files = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) if (value !== undefined && value !== null) form.append(key, String(value));
  for (const [key, file] of Object.entries(files)) form.append(key, new Blob([file.data], { type: file.type }), file.name);
  return form;
}

/** Several named sheets in one .xlsx: `{ name: rows }`. */
export function xlsxSheetsFile(sheets) {
  const book = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  return Buffer.from(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
}
