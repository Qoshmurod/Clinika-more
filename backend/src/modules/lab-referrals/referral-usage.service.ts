import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { dateInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { ControlAlertsService } from '../control-alerts/control-alerts.service';
import { daysBetween } from '../lab-control/domain/reagent-control';
import { NORM_BACKFILL_DAYS, ReagentControlService } from '../lab-control/reagent-control.service';
import { REGISTERED_FROM_SQL, SITE_STAGE_REACHED_SQL, SITE_TESTS_FROM_SQL, STAGE_REACHED_SQL } from '../lab-control/registered-tests';
import { SettingsService } from '../settings/settings.service';
import { usageChanges, UsageLine } from './domain/referral';

export type { UsageLine } from './domain/referral';

/**
 * Reagents of tests another laboratory does. The daily deduction skips them by itself; a sample sent, or a sending
 * cancelled, after the day was deducted re-counts that day at once, like a late analysis stage mark.
 */
@Injectable()
export class ReferralUsageService {
  constructor(
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly alerts: ControlAlertsService,
    private readonly control: ReagentControlService,
  ) {}

  /** Services of the samples' visits and protocols with the last stage counted for each. */
  lines(manager: EntityManager, sampleIds: string[]): Promise<UsageLine[]> {
    return manager.query(
      `SELECT qts.id::text AS id, qts.service_id AS "serviceId", sv.name AS "serviceName", to_char(t.queue_date, 'YYYY-MM-DD') AS day, ${STAGE_REACHED_SQL} AS reached
         ${REGISTERED_FROM_SQL}
         JOIN services sv ON sv.id = qts.service_id
        WHERE t.id IN (SELECT queue_ticket_id FROM lab_samples WHERE id = ANY($1::uuid[]))
       UNION ALL
       SELECT concat(ps.protocol_id, ps.service_id), ps.service_id, sv.name, to_char(ps.day, 'YYYY-MM-DD'), ${SITE_STAGE_REACHED_SQL}
         ${SITE_TESTS_FROM_SQL}
         JOIN services sv ON sv.id = ps.service_id
        WHERE tp.sample_id = ANY($1::uuid[])`,
      [sampleIds],
    );
  }

  changed(before: UsageLine[], after: UsageLine[]): UsageLine[] {
    return usageChanges(before, after);
  }

  /** Runs after the commit. Days not deducted yet are left to the regular run, days past the back-fill limit as they are. */
  async settle(changed: UsageLine[], why: string, user: AuthUser, meta: RequestMeta): Promise<void> {
    if (!changed.length) return;
    const today = dateInTz(await this.settings.getTimezone());
    const days = new Map<string, { line: UsageLine; tests: number }>();
    for (const line of changed) {
      if (line.day >= today || daysBetween(line.day, today, NORM_BACKFILL_DAYS + 2).length > NORM_BACKFILL_DAYS + 1) continue;
      const key = `${line.serviceId}|${line.day}`;
      days.set(key, { line, tests: (days.get(key)?.tests ?? 0) + 1 });
    }
    for (const { line, tests } of days.values()) {
      const res = await this.control.resettleDay(line.serviceId, line.day, why);
      if (!res.reagents) continue;
      await this.audit.log({
        userId: user.id,
        action: AuditAction.UPDATE,
        module: AUDIT_MODULES.LAB_CONTROL,
        entity: 'LabReferralUsage',
        entityId: line.serviceId,
        newValue: { serviceId: line.serviceId, day: line.day, lines: tests, returned: res.returned, taken: res.taken },
        description: `Reagent use re-counted, tests of another laboratory: ${line.serviceName}, ${line.day}`,
        meta,
      });
      this.alerts.notify(
        'REFERRAL_RECOUNTED',
        [
          { label: 'Xizmat', value: line.serviceName },
          { label: 'Kun', value: line.day },
          { label: 'Tahlillar soni', value: tests },
          { label: 'Sabab', value: why },
          { label: 'Omborga qaytdi', value: res.returned || null },
          { label: 'Qo‘shimcha yechildi', value: res.taken || null },
        ],
        user,
      );
    }
  }
}
