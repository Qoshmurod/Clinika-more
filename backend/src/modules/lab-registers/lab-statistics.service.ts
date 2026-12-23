import { BadRequestException, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { DataSource } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { dateInTz, dayRangeToUtc } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { dataRows, headerRows, MONTHS_UZ, signature, titleRows } from '../lab-control/xlsx-layout';
import { KIND_LABEL, ObjectKind } from '../sampling-acts/domain/act-rules';
import { SettingsService } from '../settings/settings.service';

/** TESTS: patient indicators; ORGANISMS: isolated microorganisms; SITE_SAMPLES by kind of object; SITE_TESTS: their indicators. */
export const STATISTICS_SECTIONS = ['TESTS', 'ORGANISMS', 'SITE_SAMPLES', 'SITE_TESTS'] as const;
export type StatisticsSection = (typeof STATISTICS_SECTIONS)[number];

export interface StatisticsRow {
  section: StatisticsSection;
  /** Name of the indicator or microorganism; the object kind code in SITE_SAMPLES. */
  name: string;
  /** January to December. `positive`: positive answers, or not meeting the requirement; null where it has no meaning. */
  months: { count: number; positive: number | null }[];
  total: { count: number; positive: number | null };
}

export interface LabStatistics {
  year: number;
  rows: StatisticsRow[];
}

const SHEETS: Record<StatisticsSection, { sheet: string; title: string; name: string; positive: string | null }> = {
  TESTS: { sheet: 'Tahlillar', title: 'Bajarilgan tahlillar', name: 'Ko‘rsatkich', positive: 'Musbat' },
  ORGANISMS: { sheet: 'Mikroorganizmlar', title: 'Ajratilgan mikroorganizmlar', name: 'Mikroorganizm', positive: null },
  SITE_SAMPLES: { sheet: 'Obyekt namunalari', title: 'Tekshirilgan obyekt namunalari', name: 'Namuna turi', positive: 'Mos emas' },
  SITE_TESTS: { sheet: 'Obyekt tahlillari', title: 'Obyekt namunalari ko‘rsatkichlari', name: 'Ko‘rsatkich', positive: 'Mos emas' },
};

/** Approved results of a year by month. A result belongs to the month it was approved in. */
@Injectable()
export class LabStatisticsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  async report(yearParam?: number): Promise<LabStatistics> {
    const tz = await this.settings.getTimezone();
    const thisYear = Number(dateInTz(tz).slice(0, 4));
    const year = yearParam ?? thisYear;
    if (year > thisYear) throw new BadRequestException('The date is in the future');
    const range = dayRangeToUtc(tz, `${year}-01-01`, `${year}-12-31`);
    const rows = await this.dataSource.query<{ section: StatisticsSection; name: string; month: number; count: number; positive: number | null }[]>(
      `WITH reports AS (SELECT id, extract(month FROM approved_at AT TIME ZONE $3)::int AS month FROM lab_reports WHERE status = 'APPROVED' AND approved_at >= $1 AND approved_at < $2),
            protocols AS (SELECT id, sample_id, extract(month FROM approved_at AT TIME ZONE $3)::int AS month FROM test_protocols WHERE status = 'APPROVED' AND approved_at >= $1 AND approved_at < $2)
       SELECT 'TESTS' AS section, t.name, r.month, count(*)::int AS count, count(*) FILTER (WHERE v.is_positive)::int AS positive
         FROM reports r JOIN lab_report_values v ON v.report_id = r.id JOIN lab_tests t ON t.id = v.test_id
        WHERE v.value_text IS NOT NULL OR v.value_numeric IS NOT NULL GROUP BY t.id, t.name, r.month
       UNION ALL
       SELECT 'ORGANISMS', o.name, r.month, count(*)::int, NULL FROM reports r JOIN lab_report_isolates i ON i.report_id = r.id JOIN lab_organisms o ON o.id = i.organism_id GROUP BY o.id, o.name, r.month
       UNION ALL
       SELECT 'SITE_SAMPLES', o.kind, p.month, count(*)::int, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM test_protocol_values v WHERE v.protocol_id = p.id AND v.conforms = false))::int
         FROM protocols p JOIN lab_sample_objects o ON o.sample_id = p.sample_id GROUP BY o.kind, p.month
       UNION ALL
       SELECT 'SITE_TESTS', t.name, p.month, count(*)::int, count(*) FILTER (WHERE v.conforms = false)::int
         FROM protocols p JOIN test_protocol_values v ON v.protocol_id = p.id JOIN lab_tests t ON t.id = v.test_id WHERE v.value IS NOT NULL GROUP BY t.id, t.name, p.month`,
      [range.from, range.to, tz],
    );
    const byKey = new Map<string, StatisticsRow>();
    for (const { section, name, month, count, positive } of rows) {
      const zero = () => ({ count: 0, positive: positive === null ? null : 0 });
      const key = `${section}|${name}`;
      const row = byKey.get(key) ?? { section, name, months: Array.from({ length: 12 }, zero), total: zero() };
      byKey.set(key, row);
      // two indicators may share a name: their counts are added
      for (const cell of [row.months[month - 1], row.total]) {
        cell.count += count;
        if (positive !== null) cell.positive = (cell.positive ?? 0) + positive;
      }
    }
    return { year, rows: [...byKey.values()].sort((a, b) => STATISTICS_SECTIONS.indexOf(a.section) - STATISTICS_SECTIONS.indexOf(b.section) || a.name.localeCompare(b.name, 'uz')) };
  }

  async exportXlsx(yearParam: number | undefined, user: AuthUser, meta: RequestMeta): Promise<{ name: string; data: Buffer }> {
    const { year, rows } = await this.report(yearParam);
    const s = await this.settings.getAll();
    const wb = new ExcelJS.Workbook();
    for (const section of STATISTICS_SECTIONS) {
      const { sheet, title, name, positive } = SHEETS[section];
      const own = rows.filter((r) => r.section === section);
      const ws = wb.addWorksheet(sheet);
      ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
      const sub = positive ? ['Jami', positive] : undefined;
      const head = [{ h: '№', w: 5 }, { h: name, w: 36 }, ...[...MONTHS_UZ, `${year} yil`].map((h) => ({ h, w: 10, sub }))];
      let row = titleRows(ws, positive ? 28 : 15, s, title, `${year} yil`, year);
      row = headerRows(ws, row, head);
      const cells = (c: StatisticsRow['total']) => (positive ? [c.count, c.positive] : [c.count]);
      row = dataRows(ws, row, own.map((r, i) => [i + 1, section === 'SITE_SAMPLES' ? KIND_LABEL[r.name as ObjectKind] : r.name, ...r.months.flatMap(cells), ...cells(r.total)]));
      signature(ws, row, null);
    }
    await this.audit.log({
      userId: user.id,
      action: AuditAction.EXPORT,
      module: AUDIT_MODULES.LAB_REGISTERS,
      entity: 'LabStatistics',
      entityId: null,
      newValue: { year },
      description: `Laboratory statistics exported: ${year}`,
      meta,
    });
    return { name: `laboratoriya-hisobot-${year}.xlsx`, data: Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer) };
  }
}
