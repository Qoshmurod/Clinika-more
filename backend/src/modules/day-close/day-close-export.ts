import ExcelJS from 'exceljs';
import { PaymentMethod } from '../../common/constants/enums';
import { roundMoney, sumMoney } from '../../common/utils/money.util';
import { HEADER_FILL, MONEY_FORMAT, ZEBRA_FILL } from '../exports/renderers/xlsx.renderer';
import { METHOD_LABELS_UZ } from '../payments/payment-method-labels';

export interface DayCloseSheetRow {
  receipt: string;
  time: string;
  patient: string;
  service: string;
  department: string;
  method: PaymentMethod;
  contract: string;
  amount: number;
}

export interface DayCloseSheet {
  hospitalName: string;
  /** dd.MM.yyyy */
  day: string;
  /** e.g. "Yopilgan: 25.10.2026 18:05 · Karimova Dilnoza" or "Qoralama" */
  status: string;
  generatedAt: string;
  rows: DayCloseSheetRow[];
  /** A closed day prints its stored totals (`day_closures.by_method` / `total`); a draft sums its rows. */
  totals?: { byMethod: Partial<Record<PaymentMethod, number>>; total: number };
}

/** Negative lines (a refund paid out today for an earlier payment, ruling R2) print as red −N. */
const SIGNED_MONEY_FORMAT = `${MONEY_FORMAT};[Red]-${MONEY_FORMAT}`;

const COLUMNS: { header: string; width: number; money?: boolean }[] = [
  { header: '№', width: 5 },
  { header: 'Chek', width: 17 },
  { header: 'Vaqt', width: 13 },
  { header: 'Bemor', width: 26 },
  { header: 'Xizmat', width: 32 },
  { header: "Bo'lim", width: 20 },
  { header: "To'lov turi", width: 12 },
  { header: 'Shartnoma', width: 20 },
  { header: 'Summa (kassaga)', width: 16, money: true },
];

/** Day-close Excel (spec §4.6): the confirmed lines, then totals per method and the grand total — all signed sums. */
export const renderDayCloseXlsx = async (sheet: DayCloseSheet): Promise<Buffer> => {
  const wb = new ExcelJS.Workbook();
  wb.creator = sheet.hospitalName;
  wb.created = new Date();
  const ws = wb.addWorksheet(`Kun ${sheet.day}`);
  const lastCol = COLUMNS.length;
  const amountCol = lastCol;

  ws.mergeCells(1, 1, 1, lastCol);
  ws.getCell(1, 1).value = `${sheet.hospitalName} — Kunni yopish: ${sheet.day}`;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.mergeCells(2, 1, 2, lastCol);
  ws.getCell(2, 1).value = sheet.status;
  ws.getCell(2, 1).font = { italic: true, color: { argb: 'FF475569' } };

  const headerIdx = 4;
  const header = ws.getRow(headerIdx);
  COLUMNS.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    ws.getColumn(i + 1).width = c.width;
  });
  header.height = 22;
  ws.views = [{ state: 'frozen', ySplit: headerIdx }];

  sheet.rows.forEach((r, ri) => {
    const values = [ri + 1, r.receipt, r.time, r.patient, r.service, r.department, METHOD_LABELS_UZ[r.method], r.contract, r.amount];
    const row = ws.getRow(headerIdx + 1 + ri);
    values.forEach((v, ci) => {
      const cell = row.getCell(ci + 1);
      cell.value = v;
      if (COLUMNS[ci].money) cell.numFmt = SIGNED_MONEY_FORMAT;
      cell.alignment = { horizontal: COLUMNS[ci].money ? 'right' : 'left', vertical: 'top', wrapText: true };
      if (ri % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ZEBRA_FILL } };
    });
  });

  // Totals per method (only methods that occur), then the grand total
  let idx = headerIdx + sheet.rows.length + 2;
  const totals = new Map<PaymentMethod, number>();
  if (sheet.totals) {
    for (const [method, amount] of Object.entries(sheet.totals.byMethod) as [PaymentMethod, number][]) if (amount) totals.set(method, amount);
  } else {
    for (const r of sheet.rows) totals.set(r.method, roundMoney((totals.get(r.method) ?? 0) + r.amount));
  }
  const writeTotal = (label: string, amount: number, bold: boolean) => {
    ws.mergeCells(idx, 1, idx, amountCol - 1);
    const labelCell = ws.getCell(idx, 1);
    labelCell.value = label;
    labelCell.alignment = { horizontal: 'right' };
    labelCell.font = { bold };
    const amountCell = ws.getCell(idx, amountCol);
    amountCell.value = amount;
    amountCell.numFmt = SIGNED_MONEY_FORMAT;
    amountCell.font = { bold };
    idx += 1;
  };
  for (const method of Object.values(PaymentMethod)) {
    if (totals.has(method)) writeTotal(`${METHOD_LABELS_UZ[method]} jami`, totals.get(method)!, false);
  }
  writeTotal('Umumiy jami', sheet.totals?.total ?? sumMoney(sheet.rows.map((r) => r.amount)), true);

  ws.getCell(idx + 1, 1).value = `Generated: ${sheet.generatedAt}`;
  ws.getCell(idx + 1, 1).font = { size: 9, color: { argb: 'FF94A3B8' } };

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer as ArrayBuffer);
};
