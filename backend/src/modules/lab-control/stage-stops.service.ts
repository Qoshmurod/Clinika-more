import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { dateInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { ControlAlertsService } from '../control-alerts/control-alerts.service';
import { SettingsService } from '../settings/settings.service';
import { daysBetween } from './domain/reagent-control';
import { StageStopClearDto, StageStopDto, StageStopQueryDto } from './dto/lab-control.dto';
import { LabStageStop } from './entities/reagent-control.entities';
import { LINE_QTY_SQL, REGISTERED_FROM_SQL, STAGE_REACHED_SQL } from './registered-tests';
import { NORM_BACKFILL_DAYS, ReagentControlService } from './reagent-control.service';

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface StageStopLine {
  /** the ticket service line */
  id: string;
  ticketNumber: string;
  patient: string;
  quantity: number;
  service: { id: string; name: string; code: string };
  /** another laboratory does it: without a mark no stage is counted */
  sentOut: boolean;
  /** null = all stages done */
  stop: { stage: number; reason: string | null; by: UserRef; at: Date } | null;
}

export interface StageStopList {
  day: string;
  services: { id: string; name: string; code: string; stages: { position: number; name: string }[] }[];
  lines: StageStopLine[];
}

/**
 * Where a test's result came out (bacteriology: a negative after enrichment needs no plating or confirmation media):
 * the lab marks the last stage done per registered test, and the norm deduction counts only the stages done. A mark
 * made or changed after the day was deducted re-counts that day at once (gives back or takes the difference) and is
 * reported to the security chat; every mark is audit-logged.
 */
@Injectable()
export class StageStopsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly alerts: ControlAlertsService,
    private readonly control: ReagentControlService,
  ) {}

  async list(query: StageStopQueryDto): Promise<StageStopList> {
    const services = await this.dataSource.query<{ id: string; name: string; code: string }[]>(
      `SELECT s.id, s.name, s.code FROM services s
        WHERE (SELECT count(*) FROM reagent_norm_stages st WHERE st.service_id = s.id) > 1 AND ($1::uuid IS NULL OR s.id = $1::uuid)
        ORDER BY s.name`,
      [query.serviceId ?? null],
    );
    if (!services.length) return { day: query.day, services: [], lines: [] };
    const ids = services.map((s) => s.id);
    const [stages, lines] = await Promise.all([
      this.dataSource.query<{ service_id: string; position: number; name: string }[]>(
        `SELECT service_id, position, name FROM reagent_norm_stages WHERE service_id = ANY($1::uuid[]) ORDER BY position`,
        [ids],
      ),
      this.dataSource.query<
        { id: string; ticket_number: string; patient: string; quantity: string; service_id: string; stage: number | null; reached: number; reason: string | null; by_id: string | null; by_first: string | null; by_last: string | null; at: Date | null }[]
      >(
        `SELECT qts.id, t.ticket_number, trim(concat_ws(' ', pt.last_name, pt.first_name)) AS patient, ${LINE_QTY_SQL} AS quantity, qts.service_id,
                st.stage, ${STAGE_REACHED_SQL} AS reached, st.reason, u.id AS by_id, u.first_name AS by_first, u.last_name AS by_last, st.updated_at AS at
           ${REGISTERED_FROM_SQL}
           JOIN patients pt ON pt.id = t.patient_id
           LEFT JOIN lab_stage_stops st ON st.ticket_service_id = qts.id
           LEFT JOIN users u ON u.id = coalesce(st.updated_by_id, st.created_by_id)
          WHERE t.queue_date = $1 AND qts.service_id = ANY($2::uuid[])
          ORDER BY t.ticket_number, qts.id
          LIMIT 1000`,
        [query.day, ids],
      ),
    ]);
    return {
      day: query.day,
      services: services.map((s) => ({ ...s, stages: stages.filter((x) => x.service_id === s.id).map((x) => ({ position: Number(x.position), name: x.name })) })),
      lines: lines.map((l) => {
        const service = services.find((s) => s.id === l.service_id)!;
        return {
          id: l.id,
          ticketNumber: l.ticket_number,
          patient: l.patient,
          quantity: Number(l.quantity),
          service,
          sentOut: Number(l.reached) === 0,
          stop: l.stage === null ? null : { stage: Number(l.stage), reason: l.reason, by: l.by_id ? { id: l.by_id, firstName: l.by_first ?? '', lastName: l.by_last ?? '' } : null, at: l.at! },
        };
      }),
    };
  }

  async set(ticketServiceId: string, dto: StageStopDto, user: AuthUser, meta: RequestMeta): Promise<StageStopList> {
    const line = await this.line(ticketServiceId);
    const stages = await this.control.stages(line.serviceId);
    if (stages.length < 2) throw new BadRequestException({ code: 'NO_STAGES', message: 'Bu tahlil bosqichlarga bo‘linmagan' });
    if (dto.stage > stages.length) throw new BadRequestException(`Bu tahlilda ${stages.length} ta bosqich bor`);
    const out = await this.dataSource.transaction(async (manager) => {
      // Hold the service's reagents: a deduction cannot run between the mark and the re-count.
      await manager.query(`SELECT r.id FROM reagents r WHERE r.id IN (SELECT reagent_id FROM reagent_norms WHERE service_id = $1) ORDER BY r.id FOR UPDATE`, [line.serviceId]);
      const repo = manager.getRepository(LabStageStop);
      const old = await repo.findOne({ where: { ticketServiceId }, lock: { mode: 'pessimistic_write' } });
      if (old && old.stage === dto.stage) return null;
      if (old && !dto.reason) throw new BadRequestException({ code: 'REASON_REQUIRED', message: 'Belgini o‘zgartirish sababini yozing' });
      if (old) await repo.update(old.id, { stage: dto.stage, reason: dto.reason ?? null, updatedById: user.id });
      else await repo.insert({ ticketServiceId, serviceId: line.serviceId, day: line.day, stage: dto.stage, reason: dto.reason ?? null, createdById: user.id, updatedById: user.id });
      const deducted = await this.control.dayDeducted(line.serviceId, line.day, manager);
      await this.audit.log(
        {
          userId: user.id,
          action: old ? AuditAction.UPDATE : AuditAction.CREATE,
          module: AUDIT_MODULES.LAB_CONTROL,
          entity: 'LabStageStop',
          entityId: ticketServiceId,
          oldValue: old ? { stage: old.stage, reason: old.reason } : null,
          newValue: { stage: dto.stage, reason: dto.reason ?? null, serviceId: line.serviceId, day: line.day, ticket: line.ticketNumber, afterDeduction: deducted },
          description: `Analysis stage marked: ${line.serviceName}, ${line.ticketNumber}, stage ${old ? `${old.stage} → ` : ''}${dto.stage}`,
          meta,
        },
        manager,
      );
      return { oldStage: old?.stage ?? null, deducted };
    });
    if (out) await this.after(line, stages, out.oldStage, dto.stage, dto.reason ?? null, out.deducted, user);
    return this.list({ day: line.day, serviceId: line.serviceId });
  }

  /** Removes a mark: the test counts every stage again. */
  async clear(ticketServiceId: string, dto: StageStopClearDto, user: AuthUser, meta: RequestMeta): Promise<StageStopList> {
    const line = await this.line(ticketServiceId);
    const stages = await this.control.stages(line.serviceId);
    const out = await this.dataSource.transaction(async (manager) => {
      await manager.query(`SELECT r.id FROM reagents r WHERE r.id IN (SELECT reagent_id FROM reagent_norms WHERE service_id = $1) ORDER BY r.id FOR UPDATE`, [line.serviceId]);
      const repo = manager.getRepository(LabStageStop);
      const old = await repo.findOne({ where: { ticketServiceId }, lock: { mode: 'pessimistic_write' } });
      if (!old) throw new NotFoundException('Bu tahlilda belgi yo‘q');
      await repo.delete(old.id);
      const deducted = await this.control.dayDeducted(line.serviceId, line.day, manager);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.DELETE,
          module: AUDIT_MODULES.LAB_CONTROL,
          entity: 'LabStageStop',
          entityId: ticketServiceId,
          oldValue: { stage: old.stage, reason: old.reason },
          newValue: { stage: null, reason: dto.reason, serviceId: line.serviceId, day: line.day, ticket: line.ticketNumber, afterDeduction: deducted },
          description: `Analysis stage mark removed: ${line.serviceName}, ${line.ticketNumber}`,
          meta,
        },
        manager,
      );
      return { oldStage: old.stage, deducted };
    });
    await this.after(line, stages, out.oldStage, null, dto.reason, out.deducted, user);
    return this.list({ day: line.day, serviceId: line.serviceId });
  }

  /** Re-counts a deducted day, and reports a changed mark or a mark after the deduction to the security chat. */
  private async after(
    line: { serviceId: string; serviceName: string; day: string; ticketNumber: string },
    stages: { position: number; name: string }[],
    oldStage: number | null,
    newStage: number | null,
    reason: string | null,
    deducted: boolean,
    user: AuthUser,
  ) {
    const settle = deducted ? await this.control.resettleDay(line.serviceId, line.day, `${line.ticketNumber}: bosqich ${newStage ?? 'hammasi'}`) : null;
    if (oldStage === null && !deducted) return;
    const label = (s: number | null) => (s === null ? 'barcha bosqichlar' : `${s}. ${stages.find((x) => x.position === s)?.name ?? ''}`.trim());
    this.alerts.notify(
      'STAGE_STOP_CHANGED',
      [
        { label: 'Xizmat', value: line.serviceName },
        { label: 'Kun', value: line.day },
        { label: 'Navbat raqami', value: line.ticketNumber },
        { label: 'Bosqich', value: oldStage === null ? label(newStage) : `${label(oldStage)} → ${label(newStage)}` },
        { label: 'Sabab', value: reason },
        { label: 'Omborga qaytdi', value: settle?.returned ? settle.returned : null },
        { label: 'Qo‘shimcha yechildi', value: settle?.taken ? settle.taken : null },
      ],
      user,
    );
  }

  private async line(ticketServiceId: string): Promise<{ id: string; serviceId: string; serviceName: string; day: string; ticketNumber: string }> {
    const [row] = await this.dataSource.query<{ id: string; service_id: string; name: string; day: string; ticket_number: string }[]>(
      `SELECT qts.id, qts.service_id, s.name, to_char(t.queue_date, 'YYYY-MM-DD') AS day, t.ticket_number
         ${REGISTERED_FROM_SQL}
         JOIN services s ON s.id = qts.service_id
        WHERE qts.id = $1`,
      [ticketServiceId],
    );
    if (!row) throw new NotFoundException('Tahlil topilmadi');
    const today = dateInTz(await this.settings.getTimezone());
    if (row.day > today) throw new BadRequestException('Bu kun hali kelmagan');
    if (daysBetween(row.day, today, NORM_BACKFILL_DAYS + 2).length > NORM_BACKFILL_DAYS + 1) {
      throw new BadRequestException({ code: 'TOO_OLD', message: `${NORM_BACKFILL_DAYS} kundan eski tahlilni o‘zgartirib bo‘lmaydi` });
    }
    return { id: row.id, serviceId: row.service_id, serviceName: row.name, day: row.day, ticketNumber: row.ticket_number };
  }
}
