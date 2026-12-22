import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { dateInTz, dayRangeToUtc } from '../../common/utils/time.util';
import { SettingsService } from '../settings/settings.service';

export interface WorkloadRow {
  user: { id: string; firstName: string; lastName: string };
  samplesReceived: number;
  samplesAnalysed: number;
  samplesReady: number;
  /** Average receipt → ready minutes of the samples this person marked ready. */
  avgTurnaroundMinutes: number | null;
  resultsUploaded: number;
  reportsSubmitted: number;
  /** Indicators (values) in the reports this person sent for approval. */
  testsEntered: number;
  reportsApproved: number;
  /** Days with any of the above. */
  activeDays: number;
  /** testsEntered + resultsUploaded per active day. */
  testsPerDay: number | null;
}

export interface WorkloadReport {
  dateFrom: string;
  dateTo: string;
  rows: WorkloadRow[];
}

const MAX_DAYS = 366;

/** "Xodim ish yuklamasi": what each lab person did in a period (samples, results, approvals, turnaround). */
@Injectable()
export class LabWorkloadService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
  ) {}

  async report(dateFrom?: string, dateTo?: string): Promise<WorkloadReport> {
    const tz = await this.settings.getTimezone();
    const to = dateTo ?? dateInTz(tz);
    const from = dateFrom ?? `${to.slice(0, 8)}01`;
    if (to < from) throw new BadRequestException('dateTo is before dateFrom');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_DAYS) throw new BadRequestException('At most one year');
    const range = dayRangeToUtc(tz, from, to);
    // one row per (user, kind, local day); the outer query sums per user
    const rows = await this.dataSource.query<
      { user_id: string; first_name: string; last_name: string; kind: string; n: number; minutes: string | null; active_days: number }[]
    >(
      `WITH events AS (
         SELECT received_by_id AS user_id, 'received' AS kind, received_at AS at, NULL::numeric AS minutes FROM lab_samples WHERE received_at >= $1 AND received_at < $2
         UNION ALL SELECT analysis_started_by_id, 'analysed', analysis_started_at, NULL FROM lab_samples WHERE analysis_started_at >= $1 AND analysis_started_at < $2
         UNION ALL SELECT ready_by_id, 'ready', ready_at, extract(epoch FROM (ready_at - received_at)) / 60 FROM lab_samples WHERE status = 'READY' AND ready_at >= $1 AND ready_at < $2
         UNION ALL SELECT created_by_id, 'uploaded', created_at, NULL FROM lab_results WHERE lab_report_id IS NULL AND created_at >= $1 AND created_at < $2
         UNION ALL SELECT r.submitted_by_id, 'submitted', r.submitted_at, NULL FROM lab_reports r WHERE r.submitted_at >= $1 AND r.submitted_at < $2
         UNION ALL SELECT r.submitted_by_id, 'tests', r.submitted_at, NULL FROM lab_reports r JOIN lab_report_values v ON v.report_id = r.id WHERE r.submitted_at >= $1 AND r.submitted_at < $2
         UNION ALL SELECT approved_by_id, 'approved', approved_at, NULL FROM lab_reports WHERE approved_at >= $1 AND approved_at < $2
         UNION ALL SELECT submitted_by_id, 'submitted', submitted_at, NULL FROM test_protocols WHERE submitted_at >= $1 AND submitted_at < $2
         UNION ALL SELECT p.submitted_by_id, 'tests', p.submitted_at, NULL FROM test_protocols p JOIN test_protocol_values v ON v.protocol_id = p.id WHERE p.submitted_at >= $1 AND p.submitted_at < $2
         UNION ALL SELECT approved_by_id, 'approved', approved_at, NULL FROM test_protocols WHERE approved_at >= $1 AND approved_at < $2
       ), days AS (
         SELECT user_id, count(DISTINCT (at AT TIME ZONE $3)::date)::int AS active_days FROM events WHERE user_id IS NOT NULL GROUP BY user_id
       )
       SELECT e.user_id, u.first_name, u.last_name, e.kind, count(*)::int AS n, avg(e.minutes) AS minutes, d.active_days
         FROM events e
         JOIN users u ON u.id = e.user_id
         JOIN days d ON d.user_id = e.user_id
        GROUP BY e.user_id, u.first_name, u.last_name, e.kind, d.active_days`,
      [range.from, range.to, tz],
    );
    const byUser = new Map<string, WorkloadRow>();
    for (const r of rows) {
      const row =
        byUser.get(r.user_id) ??
        ({
          user: { id: r.user_id, firstName: r.first_name, lastName: r.last_name },
          samplesReceived: 0,
          samplesAnalysed: 0,
          samplesReady: 0,
          avgTurnaroundMinutes: null,
          resultsUploaded: 0,
          reportsSubmitted: 0,
          testsEntered: 0,
          reportsApproved: 0,
          activeDays: r.active_days,
          testsPerDay: null,
        } satisfies WorkloadRow);
      if (r.kind === 'received') row.samplesReceived = r.n;
      if (r.kind === 'analysed') row.samplesAnalysed = r.n;
      if (r.kind === 'ready') {
        row.samplesReady = r.n;
        row.avgTurnaroundMinutes = r.minutes == null ? null : Math.floor(Number(r.minutes));
      }
      if (r.kind === 'uploaded') row.resultsUploaded = r.n;
      if (r.kind === 'submitted') row.reportsSubmitted = r.n;
      if (r.kind === 'tests') row.testsEntered = r.n;
      if (r.kind === 'approved') row.reportsApproved = r.n;
      byUser.set(r.user_id, row);
    }
    const result = [...byUser.values()].map((row) => ({
      ...row,
      testsPerDay: row.activeDays ? Math.round(((row.testsEntered + row.resultsUploaded) / row.activeDays) * 10) / 10 : null,
    }));
    result.sort((a, b) => b.testsEntered + b.resultsUploaded + b.samplesReady - (a.testsEntered + a.resultsUploaded + a.samplesReady) || a.user.lastName.localeCompare(b.user.lastName));
    return { dateFrom: from, dateTo: to, rows: result };
  }
}
