import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Brackets, DataSource, EntityManager, In, SelectQueryBuilder } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike } from '../../common/dto/pagination-query.dto';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { pickUserRef } from '../../common/utils/person.util';
import { dateInTz, dayRangeToUtc } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { Patient } from '../patients/entities/patient.entity';
import { QueueTicket } from '../queues/entities/queue-ticket.entity';
import { SettingsService } from '../settings/settings.service';
import {
  canManageSamples,
  canViewAllSamples,
  canWorkOnSample,
  checkTransition,
  formatSampleBarcode,
  SampleStatus,
  timesAfter,
  turnaroundMinutes,
} from './domain/sample-rules';
import type { ObjectKind } from '../sampling-acts/domain/act-rules';
import { ChangeSampleStatusDto, CreateLabSampleDto, LabSampleQueryDto, LabSampleSummaryQueryDto } from './dto/lab-sample.dto';
import { LabSample } from './entities/lab-sample.entity';
import { SampleEvents } from './sample.events';

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface LabSampleView {
  id: string;
  barcode: string;
  status: SampleStatus;
  sampleType: string;
  note: string | null;
  /** Null for a sample taken at an organization's site; then `act` and `object` are set. */
  patient: { id: string; patientCode: string; firstName: string; lastName: string; middleName: string | null; birthDate: string | null } | null;
  act: { id: string; actNumber: string; organization: string; objectName: string } | null;
  object: { kind: ObjectKind; name: string; samplingPoint: string | null } | null;
  queueTicket: { id: string; ticketNumber: string; queueDate: string; doctorId: string | null } | null;
  receivedAt: Date;
  receivedBy: UserRef;
  analysisStartedAt: Date | null;
  analysisStartedBy: UserRef;
  readyAt: Date | null;
  readyBy: UserRef;
  rejectedAt: Date | null;
  rejectReason: string | null;
  labResultId: string | null;
  replacesSampleId: string | null;
  rejectionNotifiedAt: Date | null;
  /** Set once the sample is written down in the disposal log. */
  disposal: { id: string; number: number; disposedAt: Date } | null;
  /** Minutes from receipt to ready; null until ready. */
  turnaroundMinutes: number | null;
}

export interface LabSampleSummary {
  dateFrom: string;
  dateTo: string;
  /** Samples received in the period. */
  received: number;
  /** Of those: still waiting / in analysis / ready / rejected now. */
  byStatus: Record<SampleStatus, number>;
  /** Samples that became ready in the period: count, average, median and longest turnaround in minutes. */
  turnaround: { count: number; avgMinutes: number | null; medianMinutes: number | null; maxMinutes: number | null };
  /** All open samples (received or in analysis), any day, and the oldest receipt time among them. */
  open: { count: number; oldestReceivedAt: Date | null };
  /** Rejections in the period by reason (the rejection log), most frequent first. */
  rejections: { reason: string; count: number }[];
}

type Disposals = Map<string, NonNullable<LabSampleView['disposal']>>;

const present = (s: LabSample, disposals?: Disposals): LabSampleView => ({
  id: s.id,
  barcode: s.barcode,
  status: s.status,
  sampleType: s.sampleType,
  note: s.note,
  patient: s.patient
    ? {
        id: s.patient.id,
        patientCode: s.patient.patientCode,
        firstName: s.patient.firstName,
        lastName: s.patient.lastName,
        middleName: s.patient.middleName,
        birthDate: s.patient.birthDate,
      }
    : null,
  act: s.samplingAct ? { id: s.samplingAct.id, actNumber: s.samplingAct.actNumber, organization: s.samplingAct.organization, objectName: s.samplingAct.objectName } : null,
  object: s.object ? { kind: s.object.kind, name: s.object.name, samplingPoint: s.object.samplingPoint } : null,
  queueTicket: s.queueTicket
    ? { id: s.queueTicket.id, ticketNumber: s.queueTicket.ticketNumber, queueDate: s.queueTicket.queueDate, doctorId: s.queueTicket.doctorId }
    : null,
  receivedAt: s.receivedAt,
  receivedBy: pickUserRef(s.receivedBy),
  analysisStartedAt: s.analysisStartedAt,
  analysisStartedBy: pickUserRef(s.analysisStartedBy),
  readyAt: s.readyAt,
  readyBy: pickUserRef(s.readyBy),
  rejectedAt: s.rejectedAt,
  rejectReason: s.rejectReason,
  labResultId: s.labResultId,
  replacesSampleId: s.replacesSampleId,
  rejectionNotifiedAt: s.rejectionNotifiedAt,
  disposal: disposals?.get(s.id) ?? null,
  turnaroundMinutes: turnaroundMinutes(s.receivedAt, s.readyAt),
});

const USER_REF = (alias: string) => [`${alias}.id`, `${alias}.firstName`, `${alias}.lastName`];

/** Lab samples: register with barcode labels, move through received → in analysis → ready, turnaround numbers. */
@Injectable()
export class LabSamplesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly events: SampleEvents,
  ) {}

  private baseQuery(manager: EntityManager = this.dataSource.manager): SelectQueryBuilder<LabSample> {
    return manager
      .getRepository(LabSample)
      .createQueryBuilder('s')
      .leftJoin('s.patient', 'p')
      .addSelect(['p.id', 'p.patientCode', 'p.firstName', 'p.lastName', 'p.middleName', 'p.birthDate'])
      .leftJoin('s.samplingAct', 'act')
      .addSelect(['act.id', 'act.actNumber', 'act.organization', 'act.objectName'])
      .leftJoin('s.object', 'obj')
      .addSelect(['obj.sampleId', 'obj.kind', 'obj.name', 'obj.samplingPoint'])
      .leftJoin('s.queueTicket', 't')
      .addSelect(['t.id', 't.ticketNumber', 't.queueDate', 't.doctorId'])
      .leftJoin('s.receivedBy', 'rb')
      .addSelect(USER_REF('rb'))
      .leftJoin('s.analysisStartedBy', 'ab')
      .addSelect(USER_REF('ab'))
      .leftJoin('s.readyBy', 'yb')
      .addSelect(USER_REF('yb'));
  }

  /** Staff with a samples / results permission see everything; a doctor only samples of their own queue. */
  private scope(qb: SelectQueryBuilder<LabSample>, user: AuthUser): SelectQueryBuilder<LabSample> {
    if (canViewAllSamples(user)) return qb;
    if (!user.doctorId) return qb.andWhere('1 = 0');
    return qb.andWhere('t.doctorId = :scopeDoctorId', { scopeDoctorId: user.doctorId });
  }

  async findAll(query: LabSampleQueryDto, user: AuthUser): Promise<Paginated<LabSampleView>> {
    const tz = await this.settings.getTimezone();
    const qb = this.scope(this.baseQuery(), user);
    if (query.status?.length) qb.andWhere('s.status IN (:...statuses)', { statuses: query.status });
    if (query.patientId) qb.andWhere('s.patientId = :patientId', { patientId: query.patientId });
    if (query.source) qb.andWhere(query.source === 'PATIENT' ? 's.patientId IS NOT NULL' : 's.samplingActId IS NOT NULL');
    if (query.queueTicketId) qb.andWhere('s.queueTicketId = :ticketId', { ticketId: query.queueTicketId });
    if (query.dateFrom || query.dateTo) {
      const range = dayRangeToUtc(tz, query.dateFrom, query.dateTo);
      if (range.from) qb.andWhere('s.receivedAt >= :from', { from: range.from });
      if (range.to) qb.andWhere('s.receivedAt < :to', { to: range.to });
    }
    if (query.search) {
      const s = `%${escapeLike(query.search)}%`;
      qb.andWhere(
        new Brackets((w) =>
          w
            .where("s.barcode ILIKE :s ESCAPE '\\'", { s })
            .orWhere("p.patientCode ILIKE :s ESCAPE '\\'", { s })
            .orWhere("(p.lastName || ' ' || p.firstName) ILIKE :s ESCAPE '\\'", { s })
            .orWhere("s.sampleType ILIKE :s ESCAPE '\\'", { s })
            .orWhere("act.actNumber ILIKE :s ESCAPE '\\'", { s })
            .orWhere("act.organization ILIKE :s ESCAPE '\\'", { s })
            .orWhere("obj.name ILIKE :s ESCAPE '\\'", { s }),
        ),
      );
    }
    qb.orderBy('s.receivedAt', query.sortOrder).addOrderBy('s.barcode', query.sortOrder).skip(query.skip).take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    const disposals = await this.disposals(rows.map((r) => r.id));
    return paginated(rows.map((r) => present(r, disposals)), total, query.page, query.limit);
  }

  async findOne(id: string, user: AuthUser): Promise<LabSampleView> {
    const sample = await this.scope(this.baseQuery().where('s.id = :id', { id }), user).getOne();
    if (!sample) throw new NotFoundException('Sample not found');
    return present(sample, await this.disposals([sample.id]));
  }

  /** Scanner lookup: the barcode exactly as printed (case-insensitive). */
  async findByBarcode(barcode: string, user: AuthUser): Promise<LabSampleView> {
    const code = barcode.trim().toUpperCase();
    const sample = await this.scope(this.baseQuery().where('s.barcode = :code', { code }), user).getOne();
    if (!sample) throw new NotFoundException('Sample not found');
    return present(sample, await this.disposals([sample.id]));
  }

  async summary(query: LabSampleSummaryQueryDto, user: AuthUser): Promise<LabSampleSummary> {
    const tz = await this.settings.getTimezone();
    const dateFrom = query.dateFrom ?? dateInTz(tz);
    const dateTo = query.dateTo ?? dateFrom;
    if (dateTo < dateFrom) throw new BadRequestException('dateTo is before dateFrom');
    const range = dayRangeToUtc(tz, dateFrom, dateTo);
    const scoped = !canViewAllSamples(user);
    if (scoped && !user.doctorId) {
      return {
        dateFrom,
        dateTo,
        received: 0,
        byStatus: { RECEIVED: 0, IN_ANALYSIS: 0, READY: 0, REJECTED: 0 },
        turnaround: { count: 0, avgMinutes: null, medianMinutes: null, maxMinutes: null },
        open: { count: 0, oldestReceivedAt: null },
        rejections: [],
      };
    }
    const join = scoped ? 'JOIN queue_tickets t ON t.id = s.queue_ticket_id AND t.doctor_id = $3' : '';
    const params = scoped ? [range.from, range.to, user.doctorId] : [range.from, range.to];
    const [counts] = await this.dataSource.query<Record<string, number>[]>(
      `SELECT count(*)::int AS received,
              count(*) FILTER (WHERE s.status = 'RECEIVED')::int AS "RECEIVED",
              count(*) FILTER (WHERE s.status = 'IN_ANALYSIS')::int AS "IN_ANALYSIS",
              count(*) FILTER (WHERE s.status = 'READY')::int AS "READY",
              count(*) FILTER (WHERE s.status = 'REJECTED')::int AS "REJECTED"
         FROM lab_samples s ${join}
        WHERE s.received_at >= $1 AND s.received_at < $2`,
      params,
    );
    const [ta] = await this.dataSource.query<{ count: number; avg: string | null; median: string | null; max: string | null }[]>(
      `SELECT count(*)::int AS count,
              avg(m) AS avg,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY m) AS median,
              max(m) AS max
         FROM (SELECT extract(epoch FROM (s.ready_at - s.received_at)) / 60 AS m
                 FROM lab_samples s ${join}
                WHERE s.status = 'READY' AND s.ready_at >= $1 AND s.ready_at < $2) x`,
      params,
    );
    const openJoin = scoped ? 'JOIN queue_tickets t ON t.id = s.queue_ticket_id AND t.doctor_id = $1' : '';
    const [open] = await this.dataSource.query<{ count: number; oldest: Date | null }[]>(
      `SELECT count(*)::int AS count, min(s.received_at) AS oldest
         FROM lab_samples s ${openJoin}
        WHERE s.status IN ('RECEIVED', 'IN_ANALYSIS')`,
      scoped ? [user.doctorId] : [],
    );
    const rejections = await this.dataSource.query<{ reason: string; count: number }[]>(
      `SELECT coalesce(s.reject_reason, '') AS reason, count(*)::int AS count
         FROM lab_samples s ${join}
        WHERE s.status = 'REJECTED' AND s.rejected_at >= $1 AND s.rejected_at < $2
        GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 20`,
      params,
    );
    const minutes = (v: string | null): number | null => (v == null ? null : Math.floor(Number(v)));
    return {
      dateFrom,
      dateTo,
      received: counts.received,
      byStatus: { RECEIVED: counts.RECEIVED, IN_ANALYSIS: counts.IN_ANALYSIS, READY: counts.READY, REJECTED: counts.REJECTED },
      turnaround: { count: ta.count, avgMinutes: minutes(ta.avg), medianMinutes: minutes(ta.median), maxMinutes: minutes(ta.max) },
      open: { count: open.count, oldestReceivedAt: open.oldest },
      rejections,
    };
  }

  async create(dto: CreateLabSampleDto, user: AuthUser, meta: RequestMeta): Promise<LabSampleView[]> {
    const tz = await this.settings.getTimezone();
    const ids = await this.dataSource.transaction(async (manager) => {
      const patient = await manager.getRepository(Patient).findOne({ where: { id: dto.patientId }, select: { id: true, patientCode: true } });
      if (!patient) throw new BadRequestException('Bemor topilmadi');
      let ticket: QueueTicket | null = null;
      if (dto.queueTicketId) {
        ticket = await manager.getRepository(QueueTicket).findOne({ where: { id: dto.queueTicketId } });
        if (!ticket) throw new BadRequestException('Navbat chiptasi topilmadi');
        if (ticket.patientId !== patient.id) throw new BadRequestException('Navbat chiptasi boshqa bemorga tegishli');
      }
      if (!canWorkOnSample(user, ticket)) throw new ForbiddenException('Namunani faqat o‘z navbatingizdagi ko‘rikka qo‘sha olasiz');
      let replaces: LabSample | null = null;
      if (dto.replacesSampleId) {
        replaces = await manager.getRepository(LabSample).findOne({ where: { id: dto.replacesSampleId } });
        if (!replaces || replaces.patientId !== patient.id) throw new BadRequestException('Almashtiriladigan namuna topilmadi');
        if (replaces.status !== 'REJECTED') throw new ConflictException({ message: 'Only a rejected sample can be replaced', code: 'SAMPLE_STATUS' });
      }
      const now = new Date();
      const day = dateInTz(tz, now);
      const repo = manager.getRepository(LabSample);
      const created: LabSample[] = [];
      for (let i = 0; i < (dto.count ?? 1); i++) {
        const barcode = await this.nextBarcode(manager, day);
        created.push(
          await repo.save(
            repo.create({
              barcode,
              patientId: patient.id,
              queueTicketId: ticket?.id ?? null,
              sampleType: dto.sampleType,
              note: dto.note ?? null,
              status: 'RECEIVED',
              receivedAt: now,
              receivedById: user.id,
              replacesSampleId: replaces?.id ?? null,
            }),
          ),
        );
      }
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.CREATE,
          module: AUDIT_MODULES.LAB_SAMPLES,
          entity: 'LabSample',
          entityId: created[0].id,
          newValue: {
            patientCode: patient.patientCode,
            sampleType: dto.sampleType,
            barcodes: created.map((s) => s.barcode),
            ticketNumber: ticket?.ticketNumber ?? null,
            replaces: replaces?.barcode ?? null,
          },
          description: `Samples received: ${created.map((s) => s.barcode).join(', ')} (${patient.patientCode})`,
          meta,
        },
        manager,
      );
      return created.map((s) => s.id);
    });
    const rows = await this.baseQuery().where({ id: In(ids) }).orderBy('s.barcode', 'ASC').getMany();
    return rows.map((r) => present(r));
  }

  async changeStatus(id: string, dto: ChangeSampleStatusDto, user: AuthUser, meta: RequestMeta): Promise<LabSampleView> {
    const rejected = await this.dataSource.transaction(async (manager) => {
      const sample = await manager.getRepository(LabSample).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!sample) throw new NotFoundException('Sample not found');
      const ticket = sample.queueTicketId ? await manager.getRepository(QueueTicket).findOne({ where: { id: sample.queueTicketId } }) : null;
      if (!canWorkOnSample(user, ticket)) throw new ForbiddenException('Bu namuna sizning navbatingizda emas');
      const check = checkTransition(sample.status, dto.status, canManageSamples(user));
      if (check === 'same') return null;
      if (check === 'needs-manage') throw new ForbiddenException('Holatni orqaga qaytarish uchun SAMPLES_MANAGE ruxsati kerak');
      if (check === 'not-allowed') throw new ConflictException({ message: `Cannot move a ${sample.status} sample to ${dto.status}`, code: 'SAMPLE_STATUS' });
      if ((await this.disposals([id], manager)).size) throw new ConflictException({ message: 'The sample is in the disposal log', code: 'SAMPLE_DISPOSED' });
      if (dto.status === 'REJECTED' && !dto.reason) throw new BadRequestException('Rad etish sababini yozing');
      if (sample.samplingActId && dto.status !== 'READY') await this.assertProtocolAllows(manager, id, dto.status);
      const before = { status: sample.status };
      const next = timesAfter(sample, dto.status, new Date(), user.id, dto.reason ?? null);
      await manager.getRepository(LabSample).update(id, { ...next, ...(dto.status === 'READY' ? {} : { labResultId: null }) });
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.LAB_SAMPLES,
          entity: 'LabSample',
          entityId: id,
          oldValue: before,
          newValue: { status: dto.status, reason: dto.reason ?? null },
          description: `Sample ${sample.barcode}: ${sample.status} → ${dto.status}`,
          meta,
        },
        manager,
      );
      // a site sample has no patient to notify
      return dto.status === 'REJECTED' && sample.patientId ? { sampleId: id, patientId: sample.patientId, sampleType: sample.sampleType, reason: dto.reason ?? '' } : null;
    });
    if (rejected) this.events.emitRejected(rejected);
    return this.findOne(id, user);
  }

  /** Entries of the disposal log that are not cancelled, by sample. */
  private async disposals(ids: string[], manager: EntityManager = this.dataSource.manager): Promise<Disposals> {
    if (!ids.length) return new Map();
    const rows: { sampleId: string; id: string; number: number; disposedAt: Date }[] = await manager.query(
      `SELECT i.sample_id AS "sampleId", d.id, d.number, d.disposed_at AS "disposedAt"
         FROM lab_disposal_items i JOIN lab_disposals d ON d.id = i.disposal_id
        WHERE i.sample_id = ANY($1::uuid[]) AND i.kind = 'SAMPLE' AND i.active`,
      [ids],
    );
    return new Map(rows.map(({ sampleId, ...d }) => [sampleId, d]));
  }

  /** A site sample with a test protocol is not rejected, and once the protocol is sent its status follows the protocol. */
  private async assertProtocolAllows(manager: EntityManager, sampleId: string, to: SampleStatus): Promise<void> {
    const [protocol]: { status: string }[] = await manager.query(`SELECT status FROM test_protocols WHERE sample_id = $1`, [sampleId]);
    if (protocol && (to !== 'IN_ANALYSIS' || protocol.status !== 'DRAFT')) {
      throw new ConflictException({ message: 'Namunaning sinov bayonnomasi bor', code: 'SAMPLE_HAS_PROTOCOL' });
    }
  }

  /** Samples for labels, in the order asked; every one must be visible to the user. */
  async forLabels(ids: string[], user: AuthUser): Promise<LabSampleView[]> {
    const rows = await this.scope(this.baseQuery().where({ id: In(ids) }), user).getMany();
    const byId = new Map(rows.map((r) => [r.id, r]));
    const missing = ids.filter((id) => !byId.has(id));
    if (missing.length) throw new NotFoundException('Sample not found');
    return ids.map((id) => present(byId.get(id)!));
  }

  /**
   * Called inside the lab result upload transaction: open samples of the same visit become READY and point at the
   * result. Returns the barcodes that changed.
   */
  async markReadyForResult(manager: EntityManager, ticketId: string, resultId: string, userId: string): Promise<string[]> {
    const rows: { barcode: string }[] = await manager.query(
      `UPDATE lab_samples
          SET status = 'READY', ready_at = now(), ready_by_id = $3, lab_result_id = $2,
              analysis_started_at = COALESCE(analysis_started_at, now()),
              analysis_started_by_id = COALESCE(analysis_started_by_id, $3),
              updated_at = now()
        WHERE queue_ticket_id = $1 AND status IN ('RECEIVED', 'IN_ANALYSIS')
        RETURNING barcode`,
      [ticketId, resultId, userId],
    );
    return (Array.isArray(rows[0]) ? (rows[0] as { barcode: string }[]) : rows).map((r) => r.barcode);
  }

  /** The bot reached the patient with the rejection notice. */
  async markRejectionNotified(sampleId: string): Promise<void> {
    await this.dataSource.getRepository(LabSample).update({ id: sampleId, status: 'REJECTED' }, { rejectionNotifiedAt: new Date() });
  }

  /** The day's next barcode, from a row-locking upsert of its counter; the lock holds until the caller's transaction commits. */
  async nextBarcode(manager: EntityManager, day: string): Promise<string> {
    const rows: { last_number: number }[] = await manager.query(
      `INSERT INTO lab_sample_counters (day, last_number) VALUES ($1, 1)
       ON CONFLICT (day) DO UPDATE SET last_number = lab_sample_counters.last_number + 1
       RETURNING last_number`,
      [day],
    );
    return formatSampleBarcode(day, Number(rows[0].last_number));
  }
}
