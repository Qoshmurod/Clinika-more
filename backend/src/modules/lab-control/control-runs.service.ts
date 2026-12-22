import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { pickUserRef } from '../../common/utils/person.util';
import { dateInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { ControlAlertsService } from '../control-alerts/control-alerts.service';
import { MedicalService } from '../services/entities/service.entity';
import { SettingsService } from '../settings/settings.service';
import { CancelControlRunDto, ControlRunDto, ControlRunQueryDto } from './dto/lab-control.dto';
import { ReagentControlRun, ReagentNorm } from './entities/reagent-control.entities';
import { NORM_BACKFILL_DAYS, ReagentControlService } from './reagent-control.service';

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface ControlRunView {
  id: string;
  day: string;
  service: { id: string; name: string; code: string };
  runs: number;
  note: string | null;
  createdBy: UserRef;
  createdAt: Date;
  cancelledAt: Date | null;
  cancelledBy: UserRef;
  cancelReason: string | null;
}

/**
 * Control runs (nazorat): kit controls, calibrators and QC samples use reagent like patient tests, so the daily norm
 * deduction counts them. A run for a day that was already deducted is deducted at once and reported to the security
 * chat (late runs are the easiest way to cover stolen reagent). A run can be cancelled only before its day is deducted.
 */
@Injectable()
export class ControlRunsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly alerts: ControlAlertsService,
    private readonly control: ReagentControlService,
  ) {}

  async list(query: ControlRunQueryDto): Promise<Paginated<ControlRunView>> {
    const qb = this.dataSource
      .getRepository(ReagentControlRun)
      .createQueryBuilder('c')
      .innerJoin('c.service', 's')
      .addSelect(['s.id', 's.name', 's.code'])
      .leftJoin('c.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .leftJoin('c.cancelledBy', 'xb')
      .addSelect(['xb.id', 'xb.firstName', 'xb.lastName']);
    if (query.serviceId) qb.andWhere('c.serviceId = :serviceId', { serviceId: query.serviceId });
    if (query.dateFrom) qb.andWhere('c.day >= :from', { from: query.dateFrom });
    if (query.dateTo) qb.andWhere('c.day <= :to', { to: query.dateTo });
    qb.orderBy('c.day', 'DESC').addOrderBy('c.createdAt', 'DESC').skip(query.skip).take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    return paginated(rows.map(present), total, query.page, query.limit);
  }

  async create(dto: ControlRunDto, user: AuthUser, meta: RequestMeta): Promise<ControlRunView & { lateExtra: number | null }> {
    const tz = await this.settings.getTimezone();
    const today = dateInTz(tz);
    const earliest = dateInTz(tz, new Date(Date.now() - NORM_BACKFILL_DAYS * 86_400_000));
    const day = dto.day.slice(0, 10);
    if (day > today) throw new BadRequestException('Kelgusi kun uchun nazorat kiritib bo‘lmaydi');
    if (day < earliest) throw new BadRequestException(`${NORM_BACKFILL_DAYS} kundan oldingi kun uchun kiritib bo‘lmaydi`);
    const late = day < today && (await this.control.dayDeducted(dto.serviceId, day));
    const { id, service } = await this.dataSource.transaction(async (manager) => {
      const service = await manager.getRepository(MedicalService).findOne({ where: { id: dto.serviceId } });
      if (!service) throw new NotFoundException('Xizmat topilmadi');
      if (!(await manager.getRepository(ReagentNorm).count({ where: { serviceId: service.id } }))) {
        throw new BadRequestException({ code: 'NO_NORMS', message: 'Bu xizmat uchun reagent me’yori belgilanmagan' });
      }
      const repo = manager.getRepository(ReagentControlRun);
      const saved = await repo.save(repo.create({ day, serviceId: service.id, runs: dto.runs, note: dto.note ?? null, createdById: user.id }));
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.CREATE,
          module: AUDIT_MODULES.LAB_CONTROL,
          entity: 'ReagentControlRun',
          entityId: saved.id,
          newValue: { day, serviceId: service.id, runs: dto.runs, note: dto.note ?? null, late },
          description: `Control runs entered: ${service.name}, ${day}, ${dto.runs}`,
          meta,
        },
        manager,
      );
      return { id: saved.id, service };
    });
    let lateExtra: number | null = null;
    if (day < today) {
      const settled = await this.control.settleLate(service.id, day);
      if (settled.reagents) lateExtra = settled.extra;
    }
    if (late) {
      this.alerts.notify(
        'CONTROL_RUNS_LATE',
        [
          { label: 'Xizmat', value: service.name },
          { label: 'Kun', value: day },
          { label: 'Nazorat o‘lchovlari', value: dto.runs },
          { label: 'Izoh', value: dto.note ?? null },
        ],
        user,
      );
    }
    return { ...(await this.one(id)), lateExtra };
  }

  async cancel(id: string, dto: CancelControlRunDto, user: AuthUser, meta: RequestMeta): Promise<ControlRunView> {
    const run = await this.dataSource.transaction(async (manager) => {
      const run = await manager.getRepository(ReagentControlRun).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!run) throw new NotFoundException('Yozuv topilmadi');
      run.service = (await manager.getRepository(MedicalService).findOne({ where: { id: run.serviceId } })) ?? undefined;
      // Hold the service's reagents so a deduction cannot start between the check and the cancel.
      await manager.query(`SELECT r.id FROM reagents r WHERE r.id IN (SELECT reagent_id FROM reagent_norms WHERE service_id = $1) ORDER BY r.id FOR UPDATE`, [run.serviceId]);
      if (run.cancelledAt) throw new ConflictException({ code: 'ALREADY_CANCELLED', message: 'Yozuv allaqachon bekor qilingan' });
      if (run.createdById !== user.id && !user.isSuperAdmin) throw new ForbiddenException('Yozuvni faqat uni kiritgan xodim bekor qiladi');
      if (await this.control.dayDeducted(run.serviceId, run.day, manager)) {
        throw new ConflictException({ code: 'ALREADY_DEDUCTED', message: 'Bu kun hisobdan chiqarilgan. Farqni inventarizatsiya orqali to‘g‘rilang.' });
      }
      await manager.getRepository(ReagentControlRun).update(id, { cancelledAt: new Date(), cancelledById: user.id, cancelReason: dto.reason });
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.CANCEL,
          module: AUDIT_MODULES.LAB_CONTROL,
          entity: 'ReagentControlRun',
          entityId: id,
          oldValue: { day: run.day, serviceId: run.serviceId, runs: run.runs },
          newValue: { cancelled: true, reason: dto.reason },
          description: `Control runs cancelled: ${run.service?.name ?? run.serviceId}, ${run.day}`,
          meta,
        },
        manager,
      );
      return run;
    });
    this.alerts.notify(
      'CONTROL_RUNS_CANCELLED',
      [
        { label: 'Xizmat', value: run.service?.name ?? null },
        { label: 'Kun', value: run.day },
        { label: 'Nazorat o‘lchovlari', value: run.runs },
        { label: 'Sabab', value: dto.reason },
      ],
      user,
    );
    return this.one(id);
  }

  private async one(id: string): Promise<ControlRunView> {
    const row = await this.dataSource.getRepository(ReagentControlRun).findOne({ where: { id }, relations: { service: true, createdBy: true, cancelledBy: true } });
    if (!row) throw new NotFoundException('Yozuv topilmadi');
    return present(row);
  }
}

const present = (c: ReagentControlRun): ControlRunView => ({
  id: c.id,
  day: c.day,
  service: { id: c.service!.id, name: c.service!.name, code: c.service!.code },
  runs: c.runs,
  note: c.note,
  createdBy: pickUserRef(c.createdBy),
  createdAt: c.createdAt,
  cancelledAt: c.cancelledAt,
  cancelledBy: pickUserRef(c.cancelledBy),
  cancelReason: c.cancelReason,
});
