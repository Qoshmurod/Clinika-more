import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { AuthUser } from '../../common/types/auth.types';
import { dateInTz } from '../../common/utils/time.util';
import { ControlAlertsService } from '../control-alerts/control-alerts.service';
import { daysBetween } from '../lab-control/domain/reagent-control';
import { NORM_BACKFILL_DAYS, ReagentControlService } from '../lab-control/reagent-control.service';
import { MedicalService } from '../services/entities/service.entity';
import { SettingsService } from '../settings/settings.service';
import { SaveProtocolServicesDto } from './dto/test-protocol.dto';
import { RequirementSetService } from './entities/requirement-set.entity';
import { TestProtocolService } from './entities/test-protocol.entity';

type Stage = { position: number; name: string };

/** A lab service that can be linked: it has reagent norms or runs on an analyzer. */
export interface LinkableService {
  id: string;
  name: string;
  code: string;
  stages: Stage[];
}

export interface ProtocolServiceView {
  serviceId: string;
  name: string;
  code: string;
  day: string;
  quantity: number;
  stage: number | null;
  stages: Stage[];
}

/** One changed line, null = not there. */
export interface ServiceChange {
  serviceId: string;
  name: string;
  day: string;
  before: { quantity: number; stage: number | null } | null;
  after: { quantity: number; stage: number | null } | null;
  /** The norm deduction of its day had already run. */
  deducted: boolean;
}

/**
 * The lab services done for a site sample. They are counted by the daily norm deduction, the staff report and the
 * analyzer check like registered patient tests. A change after the day was deducted needs a reason, re-counts the day
 * at once and is reported to the security chat: a late extra analysis is an easy way to cover missing reagent.
 */
@Injectable()
export class ProtocolServicesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
    private readonly alerts: ControlAlertsService,
    private readonly control: ReagentControlService,
  ) {}

  async linkable(): Promise<LinkableService[]> {
    const services: Omit<LinkableService, 'stages'>[] = await this.dataSource.query(
      `SELECT s.id, s.name, s.code FROM services s
        WHERE EXISTS (SELECT 1 FROM reagent_norms rn WHERE rn.service_id = s.id) OR EXISTS (SELECT 1 FROM service_analyzers sa WHERE sa.service_id = s.id)
        ORDER BY s.name`,
    );
    const stages = await this.stages(services.map((s) => s.id));
    return services.map((s) => ({ ...s, stages: stages.get(s.id) ?? [] }));
  }

  async list(protocolId: string, manager: EntityManager = this.dataSource.manager): Promise<ProtocolServiceView[]> {
    const rows = await manager.getRepository(TestProtocolService).find({ where: { protocolId }, relations: { service: true }, order: { service: { name: 'ASC' } } });
    const stages = await this.stages(rows.map((r) => r.serviceId), manager);
    return rows.map((r) => ({ serviceId: r.serviceId, name: r.service!.name, code: r.service!.code, day: r.day, quantity: r.quantity, stage: r.stage, stages: stages.get(r.serviceId) ?? [] }));
  }

  /** A new protocol starts with the services of its requirement set, counted today. */
  async copyFromSet(manager: EntityManager, setId: string, protocolId: string, day: string): Promise<void> {
    const rows = await manager.getRepository(RequirementSetService).find({ where: { setId } });
    if (rows.length) await manager.getRepository(TestProtocolService).insert(rows.map(({ serviceId, quantity }) => ({ protocolId, serviceId, quantity, day, stage: null })));
  }

  /** Replaces the list inside the caller's transaction; call `settle` with the result after the commit. `anyAge`: also days past the back-fill limit (a deleted draft). */
  async replace(manager: EntityManager, protocolId: string, dto: SaveProtocolServicesDto, anyAge = false): Promise<ServiceChange[]> {
    const today = dateInTz(await this.settings.getTimezone());
    const repo = manager.getRepository(TestProtocolService);
    const old = new Map((await repo.find({ where: { protocolId } })).map((r) => [r.serviceId, r]));
    const next = new Map(dto.services.map((s) => [s.serviceId, s]));
    const ids = [...new Set([...old.keys(), ...next.keys()])];
    if (!ids.length) return [];
    // A deduction cannot run between the change and the re-count.
    await this.holdReagents(manager, ids);
    const names = new Map((await manager.getRepository(MedicalService).find({ where: { id: In(ids) } })).map((s) => [s.id, s.name]));
    const stages = await this.stages(ids, manager);
    const changes: ServiceChange[] = [];
    for (const serviceId of ids) {
      const name = names.get(serviceId);
      if (!name) throw new BadRequestException('Xizmat topilmadi');
      const o = old.get(serviceId);
      const n = next.get(serviceId);
      const count = stages.get(serviceId)?.length ?? 0;
      if (n?.stage && n.stage > count) throw new BadRequestException({ code: 'NO_STAGES', message: `«${name}»: bunday bosqich yo‘q` });
      const before = o ? { quantity: o.quantity, stage: o.stage } : null;
      // the last stage done = every stage done
      const after = n ? { quantity: n.quantity, stage: n.stage && n.stage < count ? n.stage : null } : null;
      if (before && after && before.quantity === after.quantity && before.stage === after.stage) continue;
      const day = o?.day ?? today;
      if (!anyAge && daysBetween(day, today, NORM_BACKFILL_DAYS + 2).length > NORM_BACKFILL_DAYS + 1) {
        throw new BadRequestException({ code: 'TOO_OLD', message: `«${name}»: ${NORM_BACKFILL_DAYS} kundan eski tahlilni o‘zgartirib bo‘lmaydi` });
      }
      changes.push({ serviceId, name, day, before, after, deducted: await this.control.dayDeducted(serviceId, day, manager) });
    }
    if (!dto.reason && changes.some((c) => c.deducted)) {
      throw new BadRequestException({ code: 'REASON_REQUIRED', message: 'Bu kun sarfi yechilgan. O‘zgartirish sababini yozing' });
    }
    for (const { serviceId, day, after } of changes) {
      if (after) await repo.save({ protocolId, serviceId, day, ...after });
      else await repo.delete({ protocolId, serviceId });
    }
    return changes;
  }

  /** Re-counts the days that were already deducted and reports them. Runs after the commit. */
  async settle(changes: ServiceChange[], about: string, reason: string | null, user: AuthUser): Promise<void> {
    const label = (v: ServiceChange['after']) => (v ? `${v.quantity} ta${v.stage ? `, ${v.stage}-bosqichgacha` : ''}` : 'yo‘q');
    for (const c of changes.filter((x) => x.deducted)) {
      const res = await this.control.resettleDay(c.serviceId, c.day, `${about}: ${c.name}`);
      this.alerts.notify(
        'SITE_TESTS_CHANGED',
        [
          { label: 'Namuna', value: about },
          { label: 'Xizmat', value: c.name },
          { label: 'Kun', value: c.day },
          { label: 'Tahlillar', value: `${label(c.before)} → ${label(c.after)}` },
          { label: 'Sabab', value: reason },
          { label: 'Omborga qaytdi', value: res.returned || null },
          { label: 'Qo‘shimcha yechildi', value: res.taken || null },
        ],
        user,
      );
    }
  }

  private holdReagents(manager: EntityManager, serviceIds: string[]): Promise<unknown> {
    return manager.query(`SELECT r.id FROM reagents r WHERE r.id IN (SELECT reagent_id FROM reagent_norms WHERE service_id = ANY($1::uuid[])) ORDER BY r.id FOR UPDATE`, [serviceIds]);
  }

  private async stages(serviceIds: string[], manager: EntityManager = this.dataSource.manager): Promise<Map<string, Stage[]>> {
    const out = new Map<string, Stage[]>();
    if (!serviceIds.length) return out;
    const rows: { service_id: string; position: number; name: string }[] = await manager.query(
      `SELECT service_id, position, name FROM reagent_norm_stages WHERE service_id = ANY($1::uuid[]) ORDER BY position`,
      [serviceIds],
    );
    for (const r of rows) out.set(r.service_id, [...(out.get(r.service_id) ?? []), { position: Number(r.position), name: r.name }]);
    return out;
  }
}
