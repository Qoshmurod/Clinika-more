import ExcelJS from 'exceljs';
import { HEADER_FILL, ZEBRA_FILL } from '../exports/renderers/xlsx.renderer';
import { SystemSettings } from '../settings/settings.types';

/**
 * Layout pieces shared by the lab warehouse Excel files, following the labs' signed workbooks: an approval block
 * («Tasdiqlayman») at the top right, the title, a (possibly two-row) header, and the lab head's signature at the end.
 * Names come from the clinic settings; nothing about a person is hard-coded.
 */
export const QTY_FORMAT = '#,##0.###';
export const PRECISE_FORMAT = '#,##0.######';
export const SUM_FORMAT = '#,##0.00';

export type Cell = string | number | null;

export interface HeaderCell {
  h: string;
  w?: number;
  /** spans this many columns (a group header over sub-columns) */
  span?: number;
  /** sub-headers under a group (second header row) */
  sub?: string[];
}

/** First free row after the approval block and the titles. */
export const titleRows = (ws: ExcelJS.Worksheet, lastCol: number, s: SystemSettings, title: string, subtitle: string | null, year: number): number => {
  const org = s.requisites?.legalName || s.hospitalName;
  const col = Math.max(1, lastCol - 4);
  const lines = [
    '"Tasdiqlayman"',
    org,
    'rahbari',
    `_____________ ${s.requisites?.directorName || ''}`.trimEnd(),
    `"___" __________ ${year} yil`,
  ];
  lines.forEach((text, i) => {
    ws.mergeCells(1 + i, col, 1 + i, lastCol);
    const cell = ws.getCell(1 + i, col);
    cell.value = text;
    cell.alignment = { horizontal: 'center', wrapText: i === 1 };
    if (i === 0) cell.font = { bold: true };
  });
  ws.mergeCells(7, 1, 7, lastCol);
  ws.getCell(7, 1).value = title;
  ws.getCell(7, 1).font = { bold: true, size: 13 };
  ws.getCell(7, 1).alignment = { horizontal: 'center', wrapText: true };
  ws.getRow(7).height = 34;
  if (subtitle) {
    ws.mergeCells(8, 1, 8, lastCol);
    ws.getCell(8, 1).value = subtitle;
    ws.getCell(8, 1).alignment = { horizontal: 'center' };
  }
  return 10;
};

const styleHead = (cell: ExcelJS.Cell) => {
  cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
  cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
};

/** Writes the header at `row` (two rows when any column has sub-headers); returns the first data row. */
export const headerRows = (ws: ExcelJS.Worksheet, row: number, headers: HeaderCell[], freezeCols: number | null = 2): number => {
  const two = headers.some((h) => h.sub?.length);
  let col = 1;
  for (const h of headers) {
    const span = h.sub?.length ?? h.span ?? 1;
    if (two && !h.sub?.length) ws.mergeCells(row, col, row + 1, col + span - 1);
    else if (span > 1) ws.mergeCells(row, col, row, col + span - 1);
    ws.getCell(row, col).value = h.h;
    styleHead(ws.getCell(row, col));
    h.sub?.forEach((s, i) => {
      ws.getCell(row + 1, col + i).value = s;
      styleHead(ws.getCell(row + 1, col + i));
    });
    for (let i = 0; i < span; i++) if (h.w) ws.getColumn(col + i).width = h.w;
    col += span;
  }
  ws.getRow(row).height = 32;
  const first = row + (two ? 2 : 1);
  if (freezeCols !== null) ws.views = [{ state: 'frozen', ySplit: first - 1, xSplit: freezeCols }];
  return first;
};

/** Data rows from `row`; numbers get `formats[col]` (default quantity). Returns the next free row. */
export const dataRows = (
  ws: ExcelJS.Worksheet,
  row: number,
  rows: Cell[][],
  opts: { formats?: Record<number, string>; bold?: (i: number) => boolean; zebra?: boolean } = {},
): number => {
  rows.forEach((values, ri) => {
    const r = ws.getRow(row + ri);
    const bold = opts.bold?.(ri) ?? false;
    values.forEach((v, ci) => {
      const cell = r.getCell(ci + 1);
      cell.value = v;
      if (typeof v === 'number' && ci > 0) cell.numFmt = opts.formats?.[ci] ?? QTY_FORMAT;
      if (bold) cell.font = { bold: true };
      if (opts.zebra !== false && ri % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ZEBRA_FILL } };
    });
  });
  return row + rows.length;
};

/** The lab head's signature and a small "made at" note, two rows below `row`. */
export const signature = (ws: ExcelJS.Worksheet, row: number, department: string | null, note?: string) => {
  ws.getCell(row + 2, 2).value = `${department ?? 'Laboratoriya'} mudiri: ____________________`;
  ws.getCell(row + 2, 2).font = { bold: true };
  ws.getCell(row + 3, 1).value = `Tuzildi: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC.${note ? ` ${note}` : ''}`;
  ws.getCell(row + 3, 1).font = { size: 9, color: { argb: 'FF94A3B8' } };
};

/** Excel sheet names: ≤ 31 chars, no []:*?/\, unique (case-insensitive) within `used`. */
export const sheetName = (raw: string, used: Set<string>, fallback = 'Varaq'): string => {
  let name = raw.replace(/[[\]:*?/\\]/g, ' ').slice(0, 28).trim() || fallback;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${name.slice(0, 26)} ${n}`;
  used.add(name.toLowerCase());
  return name;
};

export const MONTHS_UZ = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr'];

/** 'YYYY-MM' → 'Yanvar' (or 'Yanvar 2026' when the report spans more than one year). */
export const monthLabel = (key: string, withYear: boolean): string => {
  const name = MONTHS_UZ[Number(key.slice(5, 7)) - 1] ?? key;
  return withYear ? `${name} ${key.slice(0, 4)}` : name;
};
