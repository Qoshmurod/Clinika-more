import { BadRequestException, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { DataSource } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { dateInTz, dayRangeToUtc } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { aggregateBalance, averagePrice, BalanceFlow, BalanceTotals, sumOf } from './domain/balance';
import { BalanceQueryDto, MonthlyBalanceQueryDto } from './dto/lab-control.dto';
import { serviceTotals, StaffServiceUsage, StaffUsageService } from './staff-usage.service';
import { Cell, dataRows, headerRows, MONTHS_UZ, PRECISE_FORMAT, signature, SUM_FORMAT, titleRows } from './xlsx-layout';

export interface BalanceSums {
  opening: number | null;
  received: number | null;
  used: number | null;
  closing: number | null;
}

export interface BalanceRow extends BalanceTotals {
  reagent: { id: string; name: string; unit: string; isActive: boolean; department: string | null };
  opening: number;
  /** Patient tests and control runs the norms counted in the period. */
  tests: number;
  controls: number;
  /** Weighted average price of the priced receipts up to the period's end (so‘m per unit); null = no price entered. */
  price: number | null;
  /** quantity × price; null without a price */
  sums: BalanceSums;
}

export interface BalanceReport {
  year: number;
  departmentId: string | null;
  department: string | null;
  rows: BalanceRow[];
}

export interface MonthlyBalanceReport extends BalanceReport {
  month: number;
  dateFrom: string;
  dateTo: string;
  /** days in the month; `received` / `used` of each row have one value per day */
  days: number;
  /** use per analysis in the month (tests and controls × current norms) */
  services: StaffServiceUsage[];
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Kirim–chiqim–qoldiq per item in the layout of the labs' workbooks: yearly (opening, receipts per month, usage per
 * month, closing; with prices: the same as quantity and sum) and monthly (opening on the 1st, the month's receipts and
 * usage, closing; usage per day; use per analysis). Built from reagent_movements, so the closing figure is the real
 * stock. Norm usage is booked on the day after the tests (the deduction runs once a day is over), so the tests of the
 * last day of a month appear in the next month.
 */
@Injectable()
export class ReagentBalanceService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly staffUsage: StaffUsageService,
  ) {}

  async report(query: BalanceQueryDto): Promise<BalanceReport> {
    const tz = await this.settings.getTimezone();
    const thisYear = Number(dateInTz(tz).slice(0, 4));
    const year = query.year ?? thisYear;
    if (year > thisYear) throw new BadRequestException('Kelgusi yil uchun hisobot yo‘q');
    return { year, ...(await this.build(tz, `${year}-01-01`, `${year}-12-31`, 'month', query.departmentId ?? null)) };
  }

  async monthly(query: MonthlyBalanceQueryDto): Promise<MonthlyBalanceReport> {
    const tz = await this.settings.getTimezone();
    const today = dateInTz(tz);
    const year = query.year ?? Number(today.slice(0, 4));
    const month = query.month ?? Number(today.slice(5, 7));
    const from = `${year}-${pad(month)}-01`;
    if (from > today) throw new BadRequestException('Kelgusi oy uchun hisobot yo‘q');
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const to = `${year}-${pad(month)}-${pad(days)}`;
    const dept = query.departmentId ?? null;
    const [base, staff] = await Promise.all([this.build(tz, from, to, 'day', dept), this.staffUsage.report({ dateFrom: from, dateTo: to, departmentId: dept ?? undefined })]);
    return { year, month, dateFrom: from, dateTo: to, days, ...base, services: serviceTotals(staff) };
  }

  private async build(tz: string, from: string, to: string, period: 'month' | 'day', dept: string | null): Promise<Omit<BalanceReport, 'year'>> {
    const range = dayRangeToUtc(tz, from, to);
    const periods = period === 'month' ? 12 : Number(to.slice(8, 10));
    const items = await this.dataSource.query<{ id: string; name: string; unit: string; is_active: boolean; department: string | null; opening: string; priced_qty: string | null; priced_sum: string | null }[]>(
      `SELECT r.id, r.name, r.unit, r.is_active, d.name AS department,
              coalesce((SELECT m.balance_after FROM reagent_movements m WHERE m.reagent_id = r.id AND m.created_at < $1 ORDER BY m.created_at DESC, m.id DESC LIMIT 1), 0) AS opening,
              p.qty AS priced_qty, p.sum AS priced_sum
         FROM reagents r
         LEFT JOIN departments d ON d.id = r.department_id
         LEFT JOIN LATERAL (
           SELECT sum(m.change) AS qty, sum(m.change * m.unit_price) AS sum FROM reagent_movements m
            WHERE m.reagent_id = r.id AND m.type = 'IN' AND m.unit_price IS NOT NULL AND m.created_at < $3
         ) p ON true
        WHERE ($2::uuid IS NULL OR r.department_id = $2::uuid)
        ORDER BY r.name`,
      [range.from, dept, range.to],
    );
    const flows = await this.dataSource.query<{ reagent_id: string; period: number; type: BalanceFlow['type']; source: string | null; change: string }[]>(
      `SELECT m.reagent_id, extract(${period === 'month' ? 'month' : 'day'} FROM m.created_at AT TIME ZONE $3)::int AS period, m.type, m.source, sum(m.change) AS change
         FROM reagent_movements m
         JOIN reagents r ON r.id = m.reagent_id
        WHERE m.created_at >= $1 AND m.created_at < $2 AND ($4::uuid IS NULL OR r.department_id = $4::uuid)
        GROUP BY m.reagent_id, 2, m.type, m.source`,
      [range.from, range.to, tz, dept],
    );
    const runs = await this.dataSource.query<{ reagent_id: string; tests: string; controls: string }[]>(
      `SELECT reagent_id, sum(tests) AS tests, sum(controls) AS controls FROM reagent_norm_runs WHERE day BETWEEN $1 AND $2 GROUP BY reagent_id`,
      [from, to],
    );
    const byReagent = new Map<string, BalanceFlow[]>();
    for (const f of flows) {
      const list = byReagent.get(f.reagent_id) ?? [];
      list.push({ month: Number(f.period), type: f.type, source: f.source, change: Number(f.change) });
      byReagent.set(f.reagent_id, list);
    }
    const rows: BalanceRow[] = [];
    for (const it of items) {
      const opening = Math.round(Number(it.opening) * 1000) / 1000;
      const f = byReagent.get(it.id) ?? [];
      if (!it.is_active && !f.length && opening === 0) continue;
      const run = runs.find((r) => r.reagent_id === it.id);
      const totals = aggregateBalance(opening, f, periods);
      const qty = Number(it.priced_qty ?? 0);
      const price = qty > 0 ? averagePrice([{ quantity: qty, unitPrice: Number(it.priced_sum) / qty }]) : null;
      rows.push({
        reagent: { id: it.id, name: it.name, unit: it.unit, isActive: it.is_active === true, department: it.department },
        opening,
        ...totals,
        tests: Number(run?.tests ?? 0),
        controls: Number(run?.controls ?? 0),
        price,
        sums: { opening: sumOf(opening, price), received: sumOf(totals.receivedTotal, price), used: sumOf(totals.usedTotal, price), closing: sumOf(totals.closing, price) },
      });
    }
    const department = dept ? ((await this.dataSource.query<{ name: string }[]>(`SELECT name FROM departments WHERE id = $1`, [dept]))[0]?.name ?? null) : null;
    return { departmentId: dept, department, rows };
  }

  /** Yearly workbook: sums (quantity and money), kirim by month, chiqim by month. Audit-logged. */
  async exportXlsx(query: BalanceQueryDto, user: AuthUser, meta: RequestMeta): Promise<{ buffer: Buffer; filename: string }> {
    const report = await this.report(query);
    const s = await this.settings.getAll();
    const wb = this.book(s.hospitalName);
    const y = report.year;
    const lab = report.department ?? 'Laboratoriya';
    const title = (what: string) => `${lab}da sarflangan reaktiv va materiallar ${what}, ${y} yil`;

    this.sumSheet(wb.addWorksheet('Yillik'), s, report, title('yillik hisoboti'), y, {
      opening: `${y - 1} yildan ${y} yil uchun qoldiq`,
      received: 'Yillik kirim',
      used: 'Yillik chiqim',
      closing: `${y} yildan ${y + 1} yil uchun qoldiq`,
    });

    const base = [{ h: '№', w: 5 }, { h: 'Nomi', w: 40 }, { h: 'O‘lchov birligi', w: 10 }];
    let ws = wb.addWorksheet('Kirim');
    let head = [...base, { h: `${y - 1}.12.31 qoldiq`, w: 12 }, ...MONTHS_UZ.map((m) => ({ h: `${m} kirim`, w: 10 })), { h: 'Jami kirim', w: 11 }, { h: 'Chiqim', w: 11 }, { h: 'Inventarizatsiya farqi', w: 13 }, { h: `${y} yil qoldiq`, w: 12 }];
    let row = headerRows(ws, titleRows(ws, head.length, s, title('kirim-chiqim hisoboti'), null, y), head);
    row = dataRows(ws, row, report.rows.map((r, i) => [i + 1, r.reagent.name, r.reagent.unit, r.opening, ...r.received, r.receivedTotal, r.usedTotal, r.inventoryDiff + r.otherAdjust, r.closing]));
    signature(ws, row, lab);

    ws = wb.addWorksheet('Chiqim');
    head = [
      ...base,
      ...MONTHS_UZ.map((m) => ({ h: `${m} chiqim`, w: 10 })),
      { h: 'Jami chiqim', w: 11 },
      { h: 'shundan me’yor bo‘yicha', w: 12 },
      { h: 'qo‘lda', w: 10 },
      { h: 'hisobdan chiqarilgan', w: 12 },
      { h: 'Tahlil soni', w: 10 },
      { h: 'Nazorat soni', w: 10 },
    ];
    row = headerRows(ws, titleRows(ws, head.length, s, title('chiqim hisoboti'), null, y), head);
    row = dataRows(ws, row, report.rows.map((r, i) => [i + 1, r.reagent.name, r.reagent.unit, ...r.used, r.usedTotal, r.normUsed, r.manualUsed, r.writtenOff, r.tests, r.controls]));
    signature(ws, row, lab);

    await this.logExport(user, meta, { year: y, departmentId: report.departmentId, rows: report.rows.length }, `Reagent balance exported: ${y}`);
    return { buffer: await this.write(wb), filename: `ombor-qoldiq-${y}.xlsx` };
  }

  /** Monthly workbook: kirim–chiqim–qoldiq with sums, usage per day, use per analysis. Audit-logged. */
  async exportMonthlyXlsx(query: MonthlyBalanceQueryDto, user: AuthUser, meta: RequestMeta): Promise<{ buffer: Buffer; filename: string }> {
    const report = await this.monthly(query);
    const s = await this.settings.getAll();
    const wb = this.book(s.hospitalName);
    const y = report.year;
    const monthName = MONTHS_UZ[report.month - 1];
    const lab = report.department ?? 'Laboratoriya';
    const next = report.month === 12 ? `${y + 1}.01.01` : `${y}.${pad(report.month + 1)}.01`;
    const dotted = report.dateFrom.replace(/-/g, '.');

    this.sumSheet(wb.addWorksheet('Oylik'), s, report, `${lab}da ${y} yil ${monthName} oyida sarflangan reaktiv va materiallar hisoboti`, y, {
      opening: `${dotted} holatiga qoldiq`,
      received: `${monthName} kirim`,
      used: `${monthName} chiqim`,
      closing: `${next} holatiga qoldiq`,
    });

    let ws = wb.addWorksheet('Kunlik sarf');
    const dayCols = Array.from({ length: report.days }, (_, i) => ({ h: String(i + 1), w: 7 }));
    const head = [{ h: '№', w: 5 }, { h: 'Nomi', w: 36 }, { h: 'Birlik', w: 8 }, ...dayCols, { h: 'Jami', w: 10 }];
    let row = headerRows(ws, titleRows(ws, head.length, s, `${lab} ${monthName} oyida reaktivlar kunlik sarfi`, `${y} yil`, y), head, 3);
    const used = report.rows.filter((r) => r.usedTotal !== 0);
    row = dataRows(ws, row, used.map((r, i) => [i + 1, r.reagent.name, r.reagent.unit, ...r.used.map((v) => (v === 0 ? null : v)), r.usedTotal]));
    signature(ws, row, lab, 'Me’yor bo‘yicha sarf tahlillardan keyingi kuni yoziladi.');

    ws = wb.addWorksheet('Tahlillar bo‘yicha');
    row = titleRows(ws, 9, s, `${lab}: ${monthName} oyida o‘tkazilgan tahlillar bo‘yicha reaktiv va material sarfi`, `${y} yil`, y);
    row = headerRows(ws, row, [
      { h: '№', w: 5 },
      { h: 'Tahlil / reaktiv nomi', w: 44 },
      { h: 'Birlik', w: 8 },
      { h: '1 tahlilga sarf', w: 12 },
      { h: '1 tahlilga muhit, litr', w: 11 },
      { h: '1000 ml suvga quruq preparat, g', w: 13 },
      { h: 'Tahlil soni', w: 10 },
      { h: 'Nazorat soni', w: 10 },
      { h: 'Jami sarf', w: 12 },
    ]);
    const lines: Cell[][] = [];
    const bold = new Set<number>();
    report.services.forEach((svc, i) => {
      bold.add(lines.length);
      lines.push([i + 1, svc.service.name, null, null, null, null, svc.tests, svc.controls, null]);
      for (const r of svc.reagents) lines.push([null, `   ${r.stage > 1 ? `${r.stage}-bosqich: ` : ''}${r.reagent.name}`, r.reagent.unit, r.perTest, r.mediumLiters, r.powderGramsPerLiter, r.tests, svc.controls, r.used]);
    });
    const totals = new Map<string, { name: string; unit: string; used: number }>();
    for (const svc of report.services) {
      for (const r of svc.reagents) {
        const t = totals.get(r.reagent.id) ?? { name: r.reagent.name, unit: r.reagent.unit, used: 0 };
        t.used = Math.round((t.used + r.used) * 1e6) / 1e6;
        totals.set(r.reagent.id, t);
      }
    }
    bold.add(lines.length);
    lines.push([null, 'Jami (reaktiv bo‘yicha)']);
    for (const t of [...totals.values()].sort((a, b) => a.name.localeCompare(b.name))) lines.push([null, `   ${t.name}`, t.unit, null, null, null, null, null, t.used]);
    row = dataRows(ws, row, lines, { formats: { 3: PRECISE_FORMAT, 8: PRECISE_FORMAT }, bold: (i) => bold.has(i), zebra: false });
    signature(ws, row, lab, 'Hozirgi me’yorlar bo‘yicha: sarf = 1 tahlilga sarf × (tahlil + nazorat); muhitda litr × g/L ÷ 1000.');

    await this.logExport(user, meta, { year: y, month: report.month, departmentId: report.departmentId, rows: report.rows.length }, `Monthly reagent balance exported: ${y}-${pad(report.month)}`);
    return { buffer: await this.write(wb), filename: `ombor-oylik-${y}-${pad(report.month)}.xlsx` };
  }

  /** Sum sheet (the yearly workbook layout): price, then opening / receipts / usage / closing as quantity and sum, with a «Jami» row. */
  private sumSheet(
    ws: ExcelJS.Worksheet,
    s: Awaited<ReturnType<SettingsService['getAll']>>,
    report: BalanceReport,
    title: string,
    year: number,
    labels: Record<keyof BalanceSums, string>,
  ) {
    const pair = ['Soni', 'Summasi'];
    const head = [
      { h: '№', w: 5 },
      { h: 'Mahsulot nomi', w: 40 },
      { h: 'O‘lchov birligi', w: 9 },
      { h: 'Narxi', w: 13 },
      { h: labels.opening, sub: pair, w: 13 },
      { h: labels.received, sub: pair, w: 13 },
      { h: labels.used, sub: pair, w: 13 },
      { h: 'Inventarizatsiya farqi', w: 13 },
      { h: labels.closing, sub: pair, w: 13 },
    ];
    let row = headerRows(ws, titleRows(ws, 13, s, title, null, year), head);
    const rows: Cell[][] = report.rows.map((r, i) => [
      i + 1,
      r.reagent.name,
      r.reagent.unit,
      r.price,
      r.opening,
      r.sums.opening,
      r.receivedTotal,
      r.sums.received,
      r.usedTotal,
      r.sums.used,
      r.inventoryDiff + r.otherAdjust,
      r.closing,
      r.sums.closing,
    ]);
    const total = (k: keyof BalanceSums) => Math.round(report.rows.reduce((a, r) => a + (r.sums[k] ?? 0), 0) * 100) / 100;
    rows.push([null, 'Jami', 'x', null, null, total('opening'), null, total('received'), null, total('used'), null, null, total('closing')]);
    const money = { 3: SUM_FORMAT, 5: SUM_FORMAT, 7: SUM_FORMAT, 9: SUM_FORMAT, 12: SUM_FORMAT };
    row = dataRows(ws, row, rows, { formats: money, bold: (i) => i === rows.length - 1 });
    const unpriced = report.rows.filter((r) => r.price === null).length;
    signature(ws, row, report.department, unpriced ? `${unpriced} ta mahsulotning kirimida narx kiritilmagan: summasi bo‘sh.` : 'Narx: kirimlardagi narxlarning o‘rtachasi.');
  }

  private book(creator: string): ExcelJS.Workbook {
    const wb = new ExcelJS.Workbook();
    wb.creator = creator;
    wb.created = new Date();
    return wb;
  }

  private async write(wb: ExcelJS.Workbook): Promise<Buffer> {
    return Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  }

  private logExport(user: AuthUser, meta: RequestMeta, newValue: Record<string, unknown>, description: string) {
    return this.audit.log({ userId: user.id, action: AuditAction.EXPORT, module: AUDIT_MODULES.LAB_CONTROL, entity: 'ReagentBalance', entityId: null, newValue, description, meta });
  }
}
