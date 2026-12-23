import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { subDays } from 'date-fns';
import { DataSource, EntityManager, In } from 'typeorm';
import { AuditAction, QueueStatus } from '../../common/constants/enums';
import { assertFileType, mimeOf, uploadedName } from '../../common/files/upload';
import { hasAnyPermission } from '../../common/permissions/effective-permissions';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { pickUserRef } from '../../common/utils/person.util';
import { phoneTail, samePhone } from '../../common/utils/phone.util';
import { dateInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { DoctorService } from '../doctors/entities/doctor-service.entity';
import { Patient } from '../patients/entities/patient.entity';
import { QueueTicketService } from '../queues/entities/queue-ticket-service.entity';
import { QueueTicket } from '../queues/entities/queue-ticket.entity';
import { SettingsService } from '../settings/settings.service';
import { TelegramChat } from '../telegram-bot/entities/telegram-chat.entity';
import { canDeleteResult, canUploadResult, RESULT_FILE_KINDS, resultTitle } from './domain/lab-result-rules';
import { UploadLabResultDto } from './dto/lab-result.dto';
import { LabResultDelivery } from './entities/lab-result-delivery.entity';
import { LabResult } from './entities/lab-result.entity';
import { ControlAlertsService } from '../control-alerts/control-alerts.service';
import { LabResultEvents } from './lab-result.events';
import { normalizeVerifyCode, newVerifyCode, ResultFileData, ResultStampService } from './result-stamp.service';
import { LabSamplesService } from '../lab-samples/lab-samples.service';

export interface LabResultView {
  id: string;
  patientId: string;
  queueTicketId: string | null;
  ticketNumber: string | null;
  title: string;
  note: string | null;
  fileName: string;
  fileMime: string;
  fileSize: number;
  createdBy: { id: string; firstName: string; lastName: string } | null;
  createdAt: Date;
  /** Telegram chats the result reached / failed to reach. */
  delivery: { sent: number; failed: number };
  /** SMS notice about it; null = none was sent. */
  sms: 'SENT' | 'DELIVERED' | 'FAILED' | null;
  verifyCode: string;
  /** Null: waiting for the lab head's approval (the patient does not see it yet). */
  releasedAt: Date | null;
  /** Generated from this structured report. */
  labReportId: string | null;
  /** The visit is not paid yet: the file is not printed, downloaded or sent until it is. */
  awaitingPayment: boolean;
}

export interface UnreleasedResultView extends LabResultView {
  patient: { id: string; patientCode: string; firstName: string; lastName: string; middleName: string | null };
}

/** What the public QR page shows: nothing medical, only that the clinic issued this file. */
export interface ResultVerification {
  title: string;
  issuedAt: string;
  patientInitials: string;
  approvedBy: string | null;
  clinic: { name: string; logo: string | null; stamp: string | null };
}

export interface PatientResults {
  items: LabResultView[];
  /** An active bot chat verified with this patient's current phone exists. */
  telegramLinked: boolean;
}

export interface PendingTicketView {
  ticketId: string;
  ticketNumber: string;
  queueDate: string;
  status: QueueStatus;
  patient: { id: string; patientCode: string; firstName: string; lastName: string; middleName: string | null };
  services: string[];
  startedAt: Date | null;
  completedAt: Date | null;
}

export interface PendingResults {
  /** The doctor provides a service of a result-issuing department (laboratory, ultrasound…). */
  enabled: boolean;
  items: PendingTicketView[];
}

/** Visits older than this no longer show up in a doctor's "waiting for a result" list. */
export const PENDING_WINDOW_DAYS = 7;
const PENDING_LIMIT = 100;

/** Ticket `t` with its payment `p`: paid, or billed to an organization / patient contract. */
const PAID_VISIT = `(t.contract_usage_id IS NOT NULL
               OR p.status = 'PAID'
               OR (p.status IN ('PARTIALLY_PAID', 'UNPAID') AND (p.contract_id IS NOT NULL OR p.patient_contract_id IS NOT NULL)))`;

/**
 * Results among `ids` whose visit is not paid: no visit, a cancelled / refunded / deleted / unpaid payment. Billing to an
 * organization or a patient contract counts as paid. Must match `PAID_VISIT_SQL` users (bot lists, deliveries).
 */
export const UNPAID_RESULT_SQL = `
  SELECT r.id FROM lab_results r
   WHERE r.id = ANY($1::uuid[]) AND r.requires_payment
     AND NOT EXISTS (
       SELECT 1 FROM queue_tickets t
         LEFT JOIN payments p ON p.id = t.payment_id AND p.deleted_at IS NULL
        WHERE t.id = r.queue_ticket_id
          AND ${PAID_VISIT})`;

const present = (r: LabResult, delivery: { sent: number; failed: number }, awaitingPayment = false, sms: LabResultView['sms'] = null): LabResultView => ({
  id: r.id,
  patientId: r.patientId,
  queueTicketId: r.queueTicketId,
  ticketNumber: r.queueTicket?.ticketNumber ?? null,
  title: r.title,
  note: r.note,
  fileName: r.fileName,
  fileMime: r.fileMime,
  fileSize: r.fileSize,
  createdBy: pickUserRef(r.createdBy),
  createdAt: r.createdAt,
  delivery,
  sms,
  verifyCode: r.verifyCode,
  releasedAt: r.releasedAt,
  labReportId: r.labReportId,
  awaitingPayment,
});

const initials = (firstName?: string | null, lastName?: string | null): string =>
  [lastName, firstName].map((n) => (n?.trim() ? `${n.trim()[0].toUpperCase()}.` : '')).filter(Boolean).join(' ');

/** Lab result files: upload, list, download, delete, and a laborant's visits still waiting for a result. */
@Injectable()
export class LabResultsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly events: LabResultEvents,
    private readonly samples: LabSamplesService,
    private readonly stamper: ResultStampService,
    private readonly alerts: ControlAlertsService,
  ) {}

  /** Staff with a lab-results permission see every patient; a doctor only the patients of their own queue (same rule as the patient card). */
  private async assertCanRead(user: AuthUser, patientId: string): Promise<void> {
    if (hasAnyPermission(user, ['LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE'])) return;
    const hasTicket = user.doctorId
      ? await this.dataSource.getRepository(QueueTicket).exists({ where: { patientId, doctorId: user.doctorId } })
      : false;
    if (!hasTicket) throw new ForbiddenException('This patient is not in your queue');
  }

  async listForPatient(patientId: string, user: AuthUser): Promise<PatientResults> {
    const patient = await this.dataSource.getRepository(Patient).findOne({ where: { id: patientId }, select: { id: true, phone: true } });
    if (!patient) throw new NotFoundException('Patient not found');
    await this.assertCanRead(user, patientId);
    const results = await this.dataSource
      .getRepository(LabResult)
      .createQueryBuilder('r')
      .leftJoin('r.queueTicket', 't')
      .addSelect(['t.id', 't.ticketNumber'])
      .leftJoin('r.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .where('r.patientId = :patientId', { patientId })
      .orderBy('r.createdAt', 'DESC')
      .addOrderBy('r.id', 'DESC')
      .getMany();
    const counts = await this.deliveryCounts(results.map((r) => r.id));
    const unpaid = await this.unpaid(results.map((r) => r.id));
    const sms = await this.smsNotices(results.map((r) => r.id));
    const tail = phoneTail(patient.phone);
    const chats = tail.length === 9 ? await this.dataSource.getRepository(TelegramChat).find({ where: { phoneTail: tail, isActive: true }, select: { id: true, phone: true } }) : [];
    const telegramLinked = chats.some((c) => samePhone(c.phone, patient.phone));
    return { items: results.map((r) => present(r, counts.get(r.id) ?? { sent: 0, failed: 0 }, unpaid.has(r.id), sms.get(r.id))), telegramLinked };
  }

  /** The file with its verification QR code; `original` (LAB_RESULTS_MANAGE) gives the file exactly as uploaded. */
  async file(id: string, user: AuthUser, original = false): Promise<ResultFileData> {
    const result = await this.dataSource.getRepository(LabResult).createQueryBuilder('r').addSelect('r.fileData').where('r.id = :id', { id }).getOne();
    if (!result?.fileData) throw new NotFoundException('Lab result not found');
    await this.assertCanRead(user, result.patientId);
    if (!user.isSuperAdmin && (await this.unpaid([id])).has(id)) throw this.unpaidError();
    const file = { name: result.fileName, mime: result.fileMime, data: result.fileData };
    if (original) {
      if (!hasAnyPermission(user, ['LAB_RESULTS_MANAGE'])) throw new ForbiddenException('The original file needs LAB_RESULTS_MANAGE');
      return file;
    }
    return this.handOut(result, file);
  }

  /** Generated report PDFs already carry their QR code; uploads get it stamped on. */
  handOut(result: Pick<LabResult, 'verifyCode' | 'labReportId'>, file: ResultFileData): Promise<ResultFileData> {
    return result.labReportId ? Promise.resolve(file) : this.stamper.stamp(file, result.verifyCode);
  }

  /** Results among `ids` that wait for their visit's payment (empty when the rule is off). */
  async unpaid(ids: string[]): Promise<Set<string>> {
    if (!ids.length || !(await this.settings.getAll()).resultsRequirePayment) return new Set();
    const rows = await this.dataSource.query<{ id: string }[]>(UNPAID_RESULT_SQL, [ids]);
    return new Set(rows.map((r) => r.id));
  }

  /** The payment rule for a document given out before the result file exists (a preliminary result). */
  async assertVisitPaid(ticketId: string | null, user: AuthUser): Promise<void> {
    if (user.isSuperAdmin || !(await this.settings.getAll()).resultsRequirePayment) return;
    const paid: unknown[] = await this.dataSource.query(
      `SELECT 1 FROM queue_tickets t LEFT JOIN payments p ON p.id = t.payment_id AND p.deleted_at IS NULL WHERE t.id = $1 AND ${PAID_VISIT}`,
      [ticketId],
    );
    if (!paid.length) throw this.unpaidError();
  }

  private unpaidError(): ConflictException {
    return new ConflictException({ code: 'RESULT_UNPAID', message: 'Tashrif to‘lanmagan: natija to‘lovdan keyin beriladi' });
  }

  /** Released results of the visits of a payment (the bot delivers them once it is paid). */
  async releasedOfPayment(paymentId: string): Promise<string[]> {
    const rows = await this.dataSource.query<{ id: string }[]>(
      `SELECT r.id FROM lab_results r JOIN queue_tickets t ON t.id = r.queue_ticket_id
        WHERE t.payment_id = $1 AND r.released_at IS NOT NULL ORDER BY r.created_at`,
      [paymentId],
    );
    return rows.map((r) => r.id);
  }

  /** Public QR check: released results only. */
  async verify(rawCode: string): Promise<ResultVerification> {
    const code = normalizeVerifyCode(rawCode);
    if (!code) throw new NotFoundException('Result not found');
    const result = await this.dataSource.getRepository(LabResult).findOne({ where: { verifyCode: code }, relations: { patient: true, releasedBy: true } });
    if (!result?.releasedAt) throw new NotFoundException('Result not found');
    const s = await this.settings.getAll();
    const approver = result.labReportId ? result.releasedBy : null;
    return {
      title: result.title,
      issuedAt: result.releasedAt.toISOString(),
      patientInitials: initials(result.patient?.firstName, result.patient?.lastName),
      approvedBy: approver ? `${approver.lastName} ${approver.firstName}`.trim() : null,
      clinic: { name: s.hospitalName, logo: s.logo, stamp: s.stamp },
    };
  }

  /** Uploaded files waiting for the lab head (only when uploads need approval), oldest first. */
  async unreleased(): Promise<UnreleasedResultView[]> {
    const rows = await this.dataSource
      .getRepository(LabResult)
      .createQueryBuilder('r')
      .innerJoin('r.patient', 'p')
      .addSelect(['p.id', 'p.patientCode', 'p.firstName', 'p.lastName', 'p.middleName'])
      .leftJoin('r.queueTicket', 't')
      .addSelect(['t.id', 't.ticketNumber'])
      .leftJoin('r.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .where('r.releasedAt IS NULL')
      .orderBy('r.createdAt', 'ASC')
      .take(200)
      .getMany();
    return rows.map((r) => ({
      ...present(r, { sent: 0, failed: 0 }),
      patient: { id: r.patient!.id, patientCode: r.patient!.patientCode, firstName: r.patient!.firstName, lastName: r.patient!.lastName, middleName: r.patient!.middleName },
    }));
  }

  /** The lab head approves an uploaded file: from now on the bot delivers it. */
  async release(id: string, user: AuthUser, meta: RequestMeta): Promise<LabResultView> {
    await this.dataSource.transaction(async (manager) => {
      const result = await manager.getRepository(LabResult).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!result) throw new NotFoundException('Lab result not found');
      result.patient = (await manager.getRepository(Patient).findOne({ where: { id: result.patientId } })) ?? undefined;
      if (result.releasedAt) throw new ConflictException({ message: 'Already released', code: 'RESULT_RELEASED' });
      if (result.createdById === user.id && !user.isSuperAdmin) {
        throw new ForbiddenException({ message: 'The person who uploaded the file cannot approve it', code: 'SAME_PERSON' });
      }
      await manager.getRepository(LabResult).update(id, { releasedAt: new Date(), releasedById: user.id });
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.LAB_RESULTS,
          entity: 'LabResult',
          entityId: id,
          newValue: { released: true, patientCode: result.patient?.patientCode ?? null, title: result.title },
          description: `Lab result approved: ${result.title}`,
          meta,
        },
        manager,
      );
    });
    this.events.emitCreated(id);
    return this.findOne(id);
  }

  /**
   * Stores a PDF generated from an approved structured report, already released. The caller commits and then calls
   * `announce(id)` so the bot delivers it.
   */
  async createGenerated(
    manager: EntityManager,
    input: { patientId: string; queueTicketId: string | null; title: string; fileName: string; data: Buffer; verifyCode: string; reportId: string; userId: string },
  ): Promise<string> {
    const repo = manager.getRepository(LabResult);
    const saved = await repo.save(
      repo.create({
        patientId: input.patientId,
        queueTicketId: input.queueTicketId,
        title: input.title,
        note: null,
        fileName: input.fileName,
        fileMime: 'application/pdf',
        fileSize: input.data.length,
        fileData: input.data,
        createdById: input.userId,
        verifyCode: input.verifyCode,
        releasedAt: new Date(),
        releasedById: input.userId,
        labReportId: input.reportId,
      }),
    );
    if (input.queueTicketId) await this.samples.markReadyForResult(manager, input.queueTicketId, saved.id, input.userId);
    return saved.id;
  }

  announce(id: string): void {
    this.events.emitCreated(id);
  }

  /** A fresh unused verification code (16 hex characters). */
  async freshVerifyCode(manager: EntityManager = this.dataSource.manager): Promise<string> {
    for (;;) {
      const code = newVerifyCode();
      if (!(await manager.getRepository(LabResult).exists({ where: { verifyCode: code } }))) return code;
    }
  }

  async pending(user: AuthUser): Promise<PendingResults> {
    if (!user.doctorId) return { enabled: false, items: [] };
    const enabled = await this.dataSource
      .getRepository(DoctorService)
      .createQueryBuilder('ds')
      .innerJoin('ds.service', 's')
      .innerJoin('s.department', 'd')
      .where('ds.doctorId = :doctorId', { doctorId: user.doctorId })
      .andWhere('d.issuesResults = true')
      .getExists();
    if (!enabled) return { enabled: false, items: [] };

    const tz = await this.settings.getTimezone();
    const since = dateInTz(tz, subDays(new Date(), PENDING_WINDOW_DAYS));
    const tickets = await this.dataSource
      .getRepository(QueueTicket)
      .createQueryBuilder('t')
      .innerJoin('t.department', 'd')
      .innerJoin('t.patient', 'p')
      .addSelect(['p.id', 'p.patientCode', 'p.firstName', 'p.lastName', 'p.middleName'])
      .where('t.doctorId = :doctorId', { doctorId: user.doctorId })
      .andWhere('d.issuesResults = true')
      .andWhere('t.status IN (:...statuses)', { statuses: [QueueStatus.IN_PROGRESS, QueueStatus.COMPLETED] })
      .andWhere('t.queueDate >= :since', { since })
      .andWhere((qb) => `NOT EXISTS ${qb.subQuery().select('1').from(LabResult, 'lr').where('lr.queueTicketId = t.id').getQuery()}`)
      .orderBy('t.queueDate', 'DESC')
      .addOrderBy('t.completedAt', 'DESC', 'NULLS FIRST')
      .addOrderBy('t.createdAt', 'DESC')
      .take(PENDING_LIMIT)
      .getMany();
    const services = await this.serviceNames(tickets.map((t) => t.id));
    return {
      enabled: true,
      items: tickets.map((t) => ({
        ticketId: t.id,
        ticketNumber: t.ticketNumber,
        queueDate: t.queueDate,
        status: t.status,
        patient: {
          id: t.patient!.id,
          patientCode: t.patient!.patientCode,
          firstName: t.patient!.firstName,
          lastName: t.patient!.lastName,
          middleName: t.patient!.middleName,
        },
        services: services.get(t.id) ?? [],
        startedAt: t.startedAt,
        completedAt: t.completedAt,
      })),
    };
  }

  async create(dto: UploadLabResultDto, file: Express.Multer.File | undefined, user: AuthUser, meta: RequestMeta): Promise<LabResultView> {
    if (!file) throw new BadRequestException('Natija fayli tanlanmagan');
    const mime = mimeOf(assertFileType(file, RESULT_FILE_KINDS));
    const fileName = uploadedName(file);
    const s = await this.settings.getAll();
    const needsApproval = s.labUploadsNeedApproval;
    if (s.resultsRequirePayment && !dto.queueTicketId) {
      throw new BadRequestException({ code: 'RESULT_NEEDS_VISIT', message: 'Natijani to‘lov qilingan tashrifga (navbat chiptasiga) bog‘lang' });
    }
    const id = await this.dataSource.transaction(async (manager) => {
      const patient = await manager.getRepository(Patient).findOne({ where: { id: dto.patientId } });
      if (!patient) throw new BadRequestException('Bemor topilmadi');
      let ticket: QueueTicket | null = null;
      let serviceNames: string[] = [];
      if (dto.queueTicketId) {
        ticket = await manager.getRepository(QueueTicket).findOne({ where: { id: dto.queueTicketId } });
        if (!ticket) throw new BadRequestException('Navbat chiptasi topilmadi');
        if (ticket.patientId !== patient.id) throw new BadRequestException('Navbat chiptasi boshqa bemorga tegishli');
        serviceNames = (await this.serviceNames([ticket.id], manager)).get(ticket.id) ?? [];
      }
      if (!canUploadResult(user, ticket)) throw new ForbiddenException('Natijani faqat o‘z navbatingizdagi ko‘rikka yuklay olasiz');
      const repo = manager.getRepository(LabResult);
      const saved = await repo.save(
        repo.create({
          patientId: patient.id,
          queueTicketId: ticket?.id ?? null,
          title: resultTitle(dto.title, serviceNames, fileName),
          note: dto.note ?? null,
          fileName,
          fileMime: mime,
          fileSize: file.size,
          fileData: file.buffer,
          createdById: user.id,
          verifyCode: await this.freshVerifyCode(manager),
          releasedAt: needsApproval ? null : new Date(),
          releasedById: needsApproval ? null : user.id,
        }),
      );
      // the visit's open samples are done once their result is in
      const readySamples = ticket ? await this.samples.markReadyForResult(manager, ticket.id, saved.id, user.id) : [];
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPLOAD,
          module: AUDIT_MODULES.LAB_RESULTS,
          entity: 'LabResult',
          entityId: saved.id,
          newValue: {
            patientCode: patient.patientCode,
            title: saved.title,
            fileName,
            fileSize: file.size,
            ticketNumber: ticket?.ticketNumber ?? null,
            readySamples,
            waitingForApproval: needsApproval,
          },
          description: `Lab result uploaded: ${saved.title} (${patient.patientCode})`,
          meta,
        },
        manager,
      );
      return saved.id;
    });
    if (!needsApproval) this.events.emitCreated(id);
    return this.findOne(id);
  }

  async remove(id: string, user: AuthUser, meta: RequestMeta, options: { byReportRevoke?: boolean } = {}): Promise<{ ok: true }> {
    const { retracted, deleted } = await this.dataSource.transaction(async (manager) => {
      const result = await manager.getRepository(LabResult).findOne({ where: { id }, relations: { patient: true } });
      if (!result) throw new NotFoundException('Lab result not found');
      if (result.labReportId && !options.byReportRevoke) {
        throw new ConflictException({ message: 'A generated result is withdrawn by revoking its report', code: 'RESULT_FROM_REPORT' });
      }
      if (!options.byReportRevoke && !canDeleteResult(user, result)) throw new ForbiddenException('Natijani faqat uni yuklagan xodim yoki ruxsati borlar o‘chiradi');
      const deliveries = await manager
        .getRepository(LabResultDelivery)
        .find({ where: { labResultId: id }, relations: { telegramChat: true } });
      await manager.getRepository(LabResult).delete(id);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.DELETE,
          module: AUDIT_MODULES.LAB_RESULTS,
          entity: 'LabResult',
          entityId: id,
          oldValue: { patientCode: result.patient?.patientCode ?? null, title: result.title, fileName: result.fileName },
          description: `Lab result deleted: ${result.title}`,
          meta,
        },
        manager,
      );
      return {
        retracted: {
          title: result.title,
          deliveries: deliveries
            .filter((d) => d.telegramChat && d.messageIds.length)
            .map((d) => ({ chatId: d.telegramChat!.chatId, language: d.telegramChat!.language, messageIds: d.messageIds })),
        },
        deleted: options.byReportRevoke ? null : { patientCode: result.patient?.patientCode ?? null, title: result.title, sent: deliveries.filter((d) => d.sentAt).length },
      };
    });
    this.events.emitDeleted(retracted);
    if (deleted) {
      this.alerts.notify(
        'RESULT_DELETE',
        [
          { label: 'Bemor', value: deleted.patientCode },
          { label: 'Natija', value: deleted.title },
          { label: 'Bemorga yuborilgan edi', value: deleted.sent ? `${deleted.sent} ta chatga` : null },
        ],
        user,
      );
    }
    return { ok: true };
  }

  private async findOne(id: string): Promise<LabResultView> {
    const result = await this.dataSource.getRepository(LabResult).findOne({ where: { id }, relations: { queueTicket: true, createdBy: true } });
    if (!result) throw new NotFoundException('Lab result not found');
    const counts = await this.deliveryCounts([id]);
    return present(result, counts.get(id) ?? { sent: 0, failed: 0 }, (await this.unpaid([id])).has(id));
  }

  private async smsNotices(resultIds: string[]): Promise<Map<string, LabResultView['sms']>> {
    if (!resultIds.length) return new Map();
    const rows = await this.dataSource.query<{ id: string; status: LabResultView['sms'] }[]>(
      `SELECT lab_result_id AS id, status FROM sms_messages WHERE lab_result_id = ANY($1::uuid[]) AND status IN ('SENT', 'DELIVERED', 'FAILED') AND NOT is_test`,
      [resultIds],
    );
    return new Map(rows.map((r) => [r.id, r.status]));
  }

  /** Sent / failed delivery counts per result, one grouped query. */
  private async deliveryCounts(resultIds: string[]): Promise<Map<string, { sent: number; failed: number }>> {
    const map = new Map<string, { sent: number; failed: number }>();
    if (!resultIds.length) return map;
    const rows = await this.dataSource
      .getRepository(LabResultDelivery)
      .createQueryBuilder('d')
      .select('d.labResultId', 'resultId')
      .addSelect('COUNT(*) FILTER (WHERE d.sentAt IS NOT NULL)', 'sent')
      .addSelect('COUNT(*) FILTER (WHERE d.sentAt IS NULL AND d.error IS NOT NULL)', 'failed')
      .where({ labResultId: In(resultIds) })
      .groupBy('d.labResultId')
      .getRawMany<{ resultId: string; sent: string; failed: string }>();
    for (const row of rows) map.set(row.resultId, { sent: Number(row.sent), failed: Number(row.failed) });
    return map;
  }

  /** Service names per ticket, one query (ticket → `queue_ticket_services.service_name` snapshot). */
  private async serviceNames(ticketIds: string[], manager = this.dataSource.manager): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    if (!ticketIds.length) return map;
    const rows = await manager
      .getRepository(QueueTicketService)
      .createQueryBuilder('qts')
      .select(['qts.id', 'qts.ticketId', 'qts.serviceName'])
      .where('qts.ticketId IN (:...ticketIds)', { ticketIds })
      .orderBy('qts.serviceName', 'ASC')
      .getMany();
    for (const row of rows) map.set(row.ticketId, [...(map.get(row.ticketId) ?? []), row.serviceName]);
    return map;
  }
}
