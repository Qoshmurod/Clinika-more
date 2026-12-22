import { PDF_FONTS } from './pdf.util';

/** Shared drawing helpers for clinic documents (results, contract acts). */
export type Doc = PDFKit.PDFDocument;

export const PDF_COLOR = { text: '#111827', muted: '#6b7280', line: '#d1d5db', head: '#f3f4f6', watermark: '#9ca3af', high: '#b91c1c', low: '#1d4ed8' } as const;

export interface ClinicHeader {
  hospitalName: string;
  address: string;
  phone: string;
  logo: string | null;
}

/** Draws a data-URL image when PDFKit supports its format (PNG / JPEG); anything else (e.g. WebP) is skipped. */
export const drawImage = (doc: Doc, dataUrl: string | null, x: number, y: number, fit: [number, number]): boolean => {
  if (!dataUrl) return false;
  try {
    doc.image(dataUrl, x, y, { fit, align: 'center', valign: 'center' });
    return true;
  } catch {
    return false;
  }
};

/** Logo, clinic name, address and phone, and a rule under them. */
export const drawClinicHeader = (doc: Doc, s: ClinicHeader, margin: number, width: number, extraLine?: string): void => {
  const top = doc.y;
  const x = drawImage(doc, s.logo, margin, top, [44, 44]) ? margin + 56 : margin;
  const textWidth = width - (x - margin);
  doc.font(PDF_FONTS.BOLD).fontSize(12.5).fillColor(PDF_COLOR.text).text(s.hospitalName, x, top + 2, { width: textWidth });
  doc
    .font(PDF_FONTS.REGULAR)
    .fontSize(8.5)
    .fillColor(PDF_COLOR.muted)
    .text([s.address, s.phone].filter(Boolean).join(' · '), x, doc.y, { width: textWidth });
  if (extraLine) doc.text(extraLine, x, doc.y, { width: textWidth });
  doc.y = Math.max(doc.y, top + 48);
  doc.moveTo(margin, doc.y + 4).lineTo(margin + width, doc.y + 4).lineWidth(0.8).strokeColor(PDF_COLOR.line).stroke();
  doc.y += 12;
  doc.x = margin;
};

/** A diagonal watermark and "label · n/N" footer on every buffered page. */
export const decoratePages = (doc: Doc, margin: number, footer: string, watermark: string | null): void => {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const { width, height } = doc.page;
    const bottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // writing inside the bottom margin must not trigger an automatic page break
    if (watermark) {
      doc.save();
      doc.rotate(-35, { origin: [width / 2, height / 2] });
      doc
        .font(PDF_FONTS.BOLD)
        .fontSize(watermark.length > 10 ? 52 : 70)
        .fillColor(PDF_COLOR.watermark)
        .fillOpacity(0.18)
        .text(watermark, 0, height / 2 - 34, { width, align: 'center', lineBreak: false });
      doc.restore();
    }
    doc
      .font(PDF_FONTS.REGULAR)
      .fontSize(7.5)
      .fillColor(PDF_COLOR.muted)
      .fillOpacity(1)
      .text(`${footer} · ${i - range.start + 1}/${range.count}`, margin, height - 28, { width: width - margin * 2, align: 'right', lineBreak: false });
    doc.page.margins.bottom = bottomMargin;
  }
};

/** Simple bordered table with a shaded header; returns nothing, moves doc.y below it and breaks pages as needed. */
export interface TableColumn {
  header: string;
  width: number;
  align?: 'left' | 'right' | 'center';
}

export const drawTable = (
  doc: Doc,
  margin: number,
  columns: TableColumn[],
  rows: { cells: string[]; bold?: boolean; colors?: (string | null)[] }[],
  options: { fontSize?: number; bottom?: number } = {},
): void => {
  const fontSize = options.fontSize ?? 9;
  const pad = 4;
  const bottom = options.bottom ?? 60;
  const totalWidth = columns.reduce((a, c) => a + c.width, 0);
  const rowHeight = (cells: string[], font: string) => {
    doc.font(font).fontSize(fontSize);
    return Math.max(...cells.map((c, i) => doc.heightOfString(c || ' ', { width: columns[i].width - pad * 2 }))) + pad * 2;
  };
  const header = () => {
    const h = rowHeight(columns.map((c) => c.header), PDF_FONTS.BOLD);
    const y = doc.y;
    doc.rect(margin, y, totalWidth, h).fill(PDF_COLOR.head);
    let x = margin;
    doc.font(PDF_FONTS.BOLD).fontSize(fontSize).fillColor(PDF_COLOR.text);
    for (const c of columns) {
      doc.text(c.header, x + pad, y + pad, { width: c.width - pad * 2, align: c.align ?? 'left' });
      x += c.width;
    }
    doc.moveTo(margin, y + h).lineTo(margin + totalWidth, y + h).lineWidth(0.5).strokeColor(PDF_COLOR.line).stroke();
    doc.y = y + h;
  };
  header();
  for (const row of rows) {
    const font = row.bold ? PDF_FONTS.BOLD : PDF_FONTS.REGULAR;
    const h = rowHeight(row.cells, font);
    if (doc.y + h > doc.page.height - bottom) {
      doc.addPage();
      header();
    }
    const y = doc.y;
    let x = margin;
    row.cells.forEach((cell, i) => {
      doc.font(font).fontSize(fontSize).fillColor(row.colors?.[i] ?? PDF_COLOR.text).text(cell, x + pad, y + pad, { width: columns[i].width - pad * 2, align: columns[i].align ?? 'left' });
      x += columns[i].width;
    });
    doc.moveTo(margin, y + h).lineTo(margin + totalWidth, y + h).lineWidth(0.4).strokeColor(PDF_COLOR.line).stroke();
    doc.y = y + h;
  }
  doc.fillColor(PDF_COLOR.text);
  doc.x = margin;
};
