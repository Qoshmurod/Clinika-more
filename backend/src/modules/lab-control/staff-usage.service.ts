import { BadRequestException, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { DataSource } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { dateInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { NormLine, staffUsage, StaffWork } from './domain/staff-usage';
import { StaffUsageQueryDto } from './dto/lab-control.dto';
import { LINE_QTY_SQL, REGISTERED_FROM_SQL, SITE_STAGE_REACHED_SQL, SITE_TESTS_FROM_SQL, STAGE_REACHED_SQL } from './registered-tests';
import { Cell, dataRows, headerRows, monthLabel, PRECISE_FORMAT, sheetName, signature, titleRows } from './xlsx-layout';

export interface StaffUsageReagent {
  reagent: { id: string; name: string; unit: string };
  perTest: number;
  /** culture media: liters of medium per analysis and grams of dry powder per liter (else null) */
  mediumLiters: number | null;
  powderGramsPerLiter: number | null;
  /** analysis stage of the norm line, and the tests that reached it */
  stage: number;
  tests: number;
  used: number;
}

export interface StaffServiceUsage {
  service: { id: string; name: string; code: string };
  tests: number;
  controls: number;
  /** per month of `months` */
  byMonth: { tests: number[]; controls: number[] };
  reagents: StaffUsageReagent[];
}

export interface StaffUsageReport {
  dateFrom: string;
  dateTo: string;
  departmentId: string | null;
  department: string | null;
  /** 'YYYY-MM' of each month in the period */
  months: string[];
  staff: {
    user: { id: string; firstName: string; lastName: string } | null;
    tests: number;
    controls: number;
    services: StaffServiceUsage[];
    totals: { reagent: { id: string; name: string; unit: string }; used: number }[];
  }[];
}

const MAX_DAYS = 366;

/** 'YYYY-MM' of every month from `from` to `to` (dates 'YYYY-MM-DD'). */
export const monthsBetween = (from: string, to: string): string[] => {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const end = to.slice(0, 7);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    out.push(key);
    if (key >= end || out.length > 24) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
};

/**
 * "Xodim bo‘yicha sarf": how much reagent each person's analyses should have used (analyses × current norm).
 * An analysis belongs to whoever started its sample's analysis (or marked it ready), else to the ticket's doctor;
 * a control run to whoever entered it. Analyses done by another laboratory are left out. Uses today's norms, so a period before a norm change is an estimate.
 */
@Injectable()
export class StaffUsageService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  async report(query: StaffUsageQueryDto): Promise<StaffUsageReport> {
    const tz = await this.settings.getTimezone();
    const to = query.dateTo ?? dateInTz(tz);
    const from = query.dateFrom ?? `${to.slice(0, 8)}01`;
    if (to < from) throw new BadRequestException('dateFrom dateTo dan keyin bo‘lmasligi kerak');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_DAYS) throw new BadRequestException('Ko‘pi bilan bir yil');
    const dept = query.departmentId ?? null;
    const work = await this.dataSource.query<{ user_id: string | null; service_id: string; month: string; reached: number; tests: string; controls: string }[]>(
      `WITH normed AS (
         SELECT DISTINCT rn.service_id FROM reagent_norms rn JOIN services sv ON sv.id = rn.service_id
          WHERE ($3::uuid IS NULL OR sv.department_id = $3::uuid)
       )
       SELECT coalesce(
                (SELECT coalesce(s.analysis_started_by_id, s.ready_by_id) FROM lab_samples s
                  WHERE s.queue_ticket_id = t.id AND s.status <> 'REJECTED' ORDER BY s.received_at DESC LIMIT 1),
                d.user_id) AS user_id,
              qts.service_id, to_char(t.queue_date, 'YYYY-MM') AS month, ${STAGE_REACHED_SQL} AS reached,
              sum(${LINE_QTY_SQL}) AS tests, 0 AS controls
         ${REGISTERED_FROM_SQL}
         LEFT JOIN doctors d ON d.id = t.doctor_id
        WHERE t.queue_date BETWEEN $1 AND $2 AND qts.service_id IN (SELECT service_id FROM normed) AND ${STAGE_REACHED_SQL} > 0
        GROUP BY 1, 2, 3, 4
       UNION ALL
       SELECT coalesce(ls.analysis_started_by_id, tp.created_by_id), ps.service_id, to_char(ps.day, 'YYYY-MM'), ${SITE_STAGE_REACHED_SQL}, sum(ps.quantity), 0
         ${SITE_TESTS_FROM_SQL}
        WHERE ps.day BETWEEN $1 AND $2 AND ps.service_id IN (SELECT service_id FROM normed) AND ${SITE_STAGE_REACHED_SQL} > 0
        GROUP BY 1, 2, 3, 4
       UNION ALL
       SELECT created_by_id, service_id, to_char(day, 'YYYY-MM'), 32767, 0, sum(runs) FROM reagent_control_runs
        WHERE day BETWEEN $1 AND $2 AND cancelled_at IS NULL AND service_id IN (SELECT service_id FROM normed)
        GROUP BY 1, 2, 3`,
      [from, to, dept],
    );
    const serviceIds = [...new Set(work.map((w) => w.service_id))];
    const userIds = [...new Set(work.map((w) => w.user_id).filter((id): id is string => !!id))];
    const [norms, services, users, deptRow] = await Promise.all([
      serviceIds.length
        ? this.dataSource.query<{ service_id: string; reagent_id: string; amount: string; medium_liters: string | null; powder_grams_per_liter: string | null; stage: number; name: string; unit: string }[]>(
            `SELECT rn.service_id, rn.reagent_id, rn.amount, rn.medium_liters, rn.powder_grams_per_liter, rn.stage, r.name, r.unit
               FROM reagent_norms rn JOIN reagents r ON r.id = rn.reagent_id WHERE rn.service_id = ANY($1::uuid[]) ORDER BY rn.stage, r.name`,
            [serviceIds],
          )
        : [],
      serviceIds.length ? this.dataSource.query<{ id: string; name: string; code: string }[]>(`SELECT id, name, code FROM services WHERE id = ANY($1::uuid[])`, [serviceIds]) : [],
      userIds.length ? this.dataSource.query<{ id: string; first_name: string; last_name: string }[]>(`SELECT id, first_name, last_name FROM users WHERE id = ANY($1::uuid[])`, [userIds]) : [],
      dept ? this.dataSource.query<{ name: string }[]>(`SELECT name FROM departments WHERE id = $1`, [dept]) : [],
    ]);
    const months = monthsBetween(from, to);
    // per person and service: analyses and controls by month (the staff sheets of the workbooks)
    const monthly = new Map<string, { tests: number[]; controls: number[] }>();
    for (const w of work) {
      const key = `${w.user_id ?? ''}|${w.service_id}`;
      const m = monthly.get(key) ?? { tests: months.map(() => 0), controls: months.map(() => 0) };
      monthly.set(key, m);
      const i = months.indexOf(w.month);
      if (i < 0) continue;
      m.tests[i] += Number(w.tests);
      m.controls[i] += Number(w.controls);
    }
    const lines: NormLine[] = norms.map((n) => ({
      serviceId: n.service_id,
      reagentId: n.reagent_id,
      amount: Number(n.amount),
      mediumLiters: n.medium_liters === null ? null : Number(n.medium_liters),
      powderGramsPerLiter: n.powder_grams_per_liter === null ? null : Number(n.powder_grams_per_liter),
      unit: n.unit,
      stage: Number(n.stage),
    }));
    const input: StaffWork[] = work.map((w) => ({ userId: w.user_id, serviceId: w.service_id, tests: Number(w.tests), controls: Number(w.controls), reached: Number(w.reached) }));
    const normOf = (serviceId: string, reagentId: string) => lines.find((l) => l.serviceId === serviceId && l.reagentId === reagentId);
    const reagent = (id: string) => {
      const n = norms.find((x) => x.reagent_id === id)!;
      return { id, name: n.name, unit: n.unit };
    };
    const service = (id: string) => services.find((s) => s.id === id) ?? { id, name: id, code: '' };
    return {
      dateFrom: from,
      dateTo: to,
      departmentId: dept,
      department: deptRow[0]?.name ?? null,
      months,
      staff: staffUsage(input, lines).map((p) => {
        const u = users.find((x) => x.id === p.userId);
        return {
          user: u ? { id: u.id, firstName: u.first_name, lastName: u.last_name } : null,
          tests: p.tests,
          controls: p.controls,
          services: p.services
            .map((s) => ({
              service: service(s.serviceId),
              tests: s.tests,
              controls: s.controls,
              byMonth: monthly.get(`${p.userId ?? ''}|${s.serviceId}`) ?? { tests: months.map(() => 0), controls: months.map(() => 0) },
              reagents: s.reagents.map((r) => {
                const n = normOf(s.serviceId, r.reagentId);
                return { reagent: reagent(r.reagentId), perTest: r.perTest, mediumLiters: n?.mediumLiters ?? null, powderGramsPerLiter: n?.powderGramsPerLiter ?? null, stage: n?.stage ?? 1, tests: r.tests, used: r.used };
              }),
            }))
            .sort((a, b) => a.service.name.localeCompare(b.service.name)),
          totals: p.totals.map((t) => ({ reagent: reagent(t.reagentId), used: t.used })).sort((a, b) => a.reagent.name.localeCompare(b.reagent.name)),
        };
      }),
    };
  }

  /**
   * Workbook-style export: a summary sheet, then one sheet per person laid out like the staff sheets of the lab
   * workbooks (analysis × month, an «tahlil» and a «nazorat» row each, «Jami» and «Jami K/A»), with the norm use per
   * reagent below. Audit-logged.
   */
  async exportXlsx(query: StaffUsageQueryDto, user: AuthUser, meta: RequestMeta): Promise<{ buffer: Buffer; filename: string }> {
    const report = await this.report(query);
    const s = await this.settings.getAll();
    const wb = new ExcelJS.Workbook();
    wb.creator = s.hospitalName;
    wb.created = new Date();
    const period = `${report.dateFrom} — ${report.dateTo}`;
    const year = Number(report.dateTo.slice(0, 4));
    const lab = report.department ?? 'Laboratoriya';
    const withYear = report.months[0]?.slice(0, 4) !== report.months[report.months.length - 1]?.slice(0, 4);
    const monthHeads = report.months.map((m) => ({ h: monthLabel(m, withYear), w: 9 }));
    const personName = (p: StaffUsageReport['staff'][number]) => (p.user ? `${p.user.lastName} ${p.user.firstName}`.trim() : 'Biriktirilmagan');
    const note = 'Hozirgi me’yorlar bo‘yicha hisoblangan.';

    const summary = wb.addWorksheet('Xodimlar');
    const sumHead = [{ h: '№', w: 5 }, { h: 'Xodim', w: 32 }, { h: 'Tahlil soni', w: 12 }, { h: 'Nazorat soni', w: 12 }, { h: 'Jami K/A', w: 12 }, { h: 'Xizmatlar', w: 10 }];
    let row = titleRows(summary, sumHead.length, s, `${lab}: xodimlar bo‘yicha tahlil va me’yoriy sarf`, period, year);
    row = headerRows(summary, row, sumHead);
    row = dataRows(summary, row, report.staff.map((p, i) => [i + 1, personName(p), p.tests, p.controls, p.tests + p.controls, p.services.length]));
    signature(summary, row, lab, note);

    const used = new Set<string>(['xodimlar']);
    for (const p of report.staff) {
      const ws = wb.addWorksheet(sheetName(personName(p), used, 'Xodim'));
      const head = [{ h: '№', w: 5 }, { h: 'Tahlil nomi', w: 40 }, { h: '', w: 28 }, ...monthHeads, { h: 'Jami', w: 10 }, { h: 'Jami K/A', w: 10 }];
      row = titleRows(ws, head.length, s, `${personName(p)}: ${report.months.length > 1 ? 'oylar bo‘yicha ' : ''}o‘tkazilgan tahlillar`, period, year);
      row = headerRows(ws, row, head, 3);
      const matrix: Cell[][] = [];
      p.services.forEach((svc, i) => {
        matrix.push([i + 1, svc.service.name, 'tahlil', ...svc.byMonth.tests, svc.tests, svc.tests + svc.controls]);
        matrix.push([null, null, 'nazorat', ...svc.byMonth.controls, svc.controls, null]);
      });
      const monthSum = (k: 'tests' | 'controls') => report.months.map((_, mi) => p.services.reduce((a, svc) => a + svc.byMonth[k][mi], 0));
      matrix.push([null, 'Jami', 'tahlil', ...monthSum('tests'), p.tests, p.tests + p.controls]);
      matrix.push([null, null, 'nazorat', ...monthSum('controls'), p.controls, null]);
      const first = row;
      row = dataRows(ws, row, matrix, { bold: (i) => i >= matrix.length - 2, zebra: false });
      for (let r = first; r < row; r += 2) {
        ws.mergeCells(r, 1, r + 1, 1);
        ws.mergeCells(r, 2, r + 1, 2);
        ws.getCell(r, 2).alignment = { vertical: 'middle', wrapText: true };
      }

      row += 1;
      ws.getCell(row, 2).value = 'Me’yor bo‘yicha reaktiv va material sarfi';
      ws.getCell(row, 2).font = { bold: true };
      row = headerRows(
        ws,
        row + 1,
        [{ h: '№' }, { h: 'Tahlil (xizmat)' }, { h: 'Reaktiv / material' }, { h: 'Birlik' }, { h: '1 tahlilga me’yor' }, { h: 'Tahlil soni' }, { h: 'Nazorat soni' }, { h: 'Sarf' }],
        null,
      );
      const rows: Cell[][] = [];
      let i = 0;
      for (const svc of p.services) {
        if (!svc.reagents.length) rows.push([++i, svc.service.name, '—', '', 0, svc.tests, svc.controls, 0]);
        for (const r of svc.reagents) rows.push([++i, svc.service.name, r.reagent.name, r.reagent.unit, r.perTest, r.tests, svc.controls, r.used]);
      }
      rows.push([null, 'Jami (reaktiv bo‘yicha)']);
      for (const t of p.totals) rows.push([null, null, t.reagent.name, t.reagent.unit, null, null, null, t.used]);
      row = dataRows(ws, row, rows, { formats: { 4: PRECISE_FORMAT, 7: PRECISE_FORMAT }, bold: (ri) => ri === rows.length - p.totals.length - 1 });
      signature(ws, row, lab, note);
    }
    await this.audit.log({
      userId: user.id,
      action: AuditAction.EXPORT,
      module: AUDIT_MODULES.LAB_CONTROL,
      entity: 'StaffReagentUsage',
      entityId: null,
      newValue: { dateFrom: report.dateFrom, dateTo: report.dateTo, departmentId: report.departmentId, staff: report.staff.length },
      description: `Staff reagent usage exported: ${period}`,
      meta,
    });
    const buffer = Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    return { buffer, filename: `xodim-sarf-${report.dateFrom}_${report.dateTo}.xlsx` };
  }
}

/** The whole lab's use per analysis: every person's work on a service added up (for the per-analysis sheet). */
export const serviceTotals = (report: StaffUsageReport): StaffServiceUsage[] => {
  const out = new Map<string, StaffServiceUsage>();
  const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
  for (const p of report.staff) {
    for (const svc of p.services) {
      const cur = out.get(svc.service.id);
      if (!cur) {
        out.set(svc.service.id, {
          ...svc,
          byMonth: { tests: [...svc.byMonth.tests], controls: [...svc.byMonth.controls] },
          reagents: svc.reagents.map((r) => ({ ...r })),
        });
        continue;
      }
      cur.tests += svc.tests;
      cur.controls += svc.controls;
      svc.byMonth.tests.forEach((v, i) => (cur.byMonth.tests[i] += v));
      svc.byMonth.controls.forEach((v, i) => (cur.byMonth.controls[i] += v));
      for (const r of svc.reagents) {
        const line = cur.reagents.find((x) => x.reagent.id === r.reagent.id);
        if (line) {
          line.used = r6(line.used + r.used);
          line.tests += r.tests;
        }
        else cur.reagents.push({ ...r });
      }
    }
  }
  return [...out.values()].sort((a, b) => a.service.name.localeCompare(b.service.name));
};
