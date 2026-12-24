import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { runInBranch } from '../../common/branch-scope/branch-scope';
import { ERROR_CODES, QUEUE_BOARD_LIMITS } from '../../common/constants/app.constants';
import { AuditAction, QueueStatus, UserStatus } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike, resolveSort } from '../../common/dto/pagination-query.dto';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { hasAnyPermission } from '../../common/permissions/effective-permissions';
import { shortDoctorName } from '../../common/utils/person.util';
import { dateInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { Appointment } from '../appointments/entities/appointment.entity';
import { AuditService } from '../audit/audit.service';
import { BranchDirectory } from '../branches/branch-directory.service';
import { DoctorService } from '../doctors/entities/doctor-service.entity';
import { Doctor } from '../doctors/entities/doctor.entity';
import { ContractCapacityError, reapplyContractUsage } from '../patient-contracts/contract-usage-reapply';
import { releaseContractUsage } from '../patient-contracts/contract-usage-release';
import { Payment } from '../payments/entities/payment.entity';
import { RealtimeService } from '../realtime/realtime.service';
import { MedicalService } from '../services/entities/service.entity';
import { SettingsService } from '../settings/settings.service';
import { Visit } from '../visits/entities/visit.entity';
import { VisitNotes, VisitsService } from '../visits/visits.service';
import { canRunQueueCommand, VISIT_COMMANDS } from './domain/queue-access';
import { InvalidQueueTransitionError, nextStatus, QueueCommand } from './domain/queue-state-machine';
import { restoreBlock } from './domain/restore-rules';
import { BoardQueryDto, QueueQueryDto } from './dto/queue.dto';
import { QueueTicketService } from './entities/queue-ticket-service.entity';
import { QueueTicket } from './entities/queue-ticket.entity';
import { QueueNumberService } from './queue-number.service';
import { QueueEvents } from './queue.events';
import { presentTicket, ticketQuery } from './queue.presenter';

const SORTS = { createdAt: 't.createdAt', sequence: 't.sequence', calledAt: 't.calledAt' };
/** May see every doctor's tickets; others (plain doctors) only their own. */
const QUEUE_READERS = ['APPOINTMENTS_VIEW', 'APPOINTMENTS_MANAGE'] as const;
/** Cancelled tickets of this many past days can be restored (moving to today follows the receiptValidityDays setting). */
const LEFTOVER_DAYS = 7;
/**
 * Whose turn it is among the waiting: a booked patient whose time has come, then walk-ins, then those who came before
 * their time. The doctor's cabinet sorts the same way (`queueTurn` in the frontend).
 */
const TURN_SQL = 'CASE WHEN t.appointment_at <= now() THEN 0 WHEN t.appointment_at IS NULL THEN 1 ELSE 2 END';
const LEFTOVER_STATUSES: QueueStatus[] = [QueueStatus.WAITING, QueueStatus.CALLED, QueueStatus.IN_PROGRESS, QueueStatus.SKIPPED];
const shiftDate = (day: string, days: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export interface QueuePlace {
  ticketNumber: string;
  status: QueueStatus;
  branchId: string;
  roomNumber: string | null;
  departmentName: string;
  /** People before this ticket; null when it is no longer waiting. */
  ahead: number | null;
}

export interface QueueBoard {
  /** Whose queue it is: a screen ignores the realtime events of other branches. */
  branch?: { id: string; code: string; name: string };
  current: {
    ticketNumber: string;
    roomNumber: string | null;
    departmentName: string;
    doctorName: string;
    calledAt: string;
    status: 'CALLED' | 'IN_PROGRESS';
  }[];
  waiting: { ticketNumber: string; departmentName: string; roomNumber: string | null }[];
  settings: { hospitalName: string; voiceAnnouncements: boolean; announcementLanguage: 'uz' | 'ru' | 'en' | 'tr' };
  serverTime: string;
}

interface TransitionOptions {
  reason?: string;
  notes?: VisitNotes;
  targetDoctorId?: string;
}

export interface TicketLine {
  /** `department` must be loaded — its prefix numbers the ticket. */
  service: MedicalService;
  serviceName: string;
  paymentItemId: string | null;
  contractItemId?: string | null;
}

export interface TicketGroup {
  doctor: Doctor;
  lines: TicketLine[];
}

export interface IssueTicketsInput {
  patientId: string;
  paymentId: string;
  createdById: string;
  queueDate: string;
  groups: TicketGroup[];
  contractUsageId?: string | null;
}

@Injectable()
export class QueuesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly visits: VisitsService,
    private readonly realtime: RealtimeService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly queueNumbers: QueueNumberService,
    private readonly branches: BranchDirectory,
    private readonly events: QueueEvents,
  ) {}

  async today(): Promise<string> {
    return dateInTz(await this.settings.getTimezone());
  }

  /** Without APPOINTMENTS_VIEW / _MANAGE (a plain doctor) the list is limited to the user's own tickets (spec D17). */
  async findAll(query: QueueQueryDto, user: AuthUser): Promise<Paginated<QueueTicket>> {
    if (!hasAnyPermission(user, QUEUE_READERS)) {
      if (!user.doctorId) throw new ForbiddenException('No doctor profile');
      query.doctorId = user.doctorId;
    }
    const date = query.date?.slice(0, 10) ?? (await this.today());
    const idsQb = this.dataSource
      .getRepository(QueueTicket)
      .createQueryBuilder('t')
      .leftJoin('t.patient', 'p')
      .select('t.id', 'id')
      .where('t.queueDate = :date', { date });
    if (query.status?.length) idsQb.andWhere('t.status IN (:...status)', { status: query.status });
    if (query.doctorId) idsQb.andWhere('t.doctorId = :doctorId', { doctorId: query.doctorId });
    if (query.departmentId) idsQb.andWhere('t.departmentId = :departmentId', { departmentId: query.departmentId });
    if (query.search) {
      idsQb.andWhere(
        "(t.ticketNumber ILIKE :s ESCAPE '\\' OR p.firstName ILIKE :s ESCAPE '\\' OR p.lastName ILIKE :s ESCAPE '\\' OR p.phone ILIKE :s ESCAPE '\\' OR p.patientCode ILIKE :s ESCAPE '\\')",
        { s: `%${escapeLike(query.search)}%` },
      );
    }
    const sort = resolveSort(query.sortBy, SORTS);
    idsQb.orderBy(sort, query.sortOrder).addOrderBy('t.id');
    const total = await idsQb.getCount();
    const ids = (await idsQb.offset(query.skip).limit(query.limit).getRawMany<{ id: string }>()).map((r) => r.id);
    if (!ids.length) return paginated([], total, query.page, query.limit);
    const rows = await ticketQuery(this.dataSource.manager).where('t.id IN (:...ids)', { ids }).getMany();
    const byId = new Map(rows.map((t) => [t.id, presentTicket(t)]));
    return paginated(ids.map((id) => byId.get(id)).filter((t): t is QueueTicket => Boolean(t)), total, query.page, query.limit);
  }

  /** Doctor's own tickets: active first, then waiting by sequence, then the rest. */
  async my(user: AuthUser, date?: string): Promise<QueueTicket[]> {
    if (!user.doctorId) throw new ForbiddenException('No doctor profile');
    const day = date?.slice(0, 10) ?? (await this.today());
    const rows = await ticketQuery(this.dataSource.manager)
      .where('t.doctorId = :doctorId AND t.queueDate = :day', { doctorId: user.doctorId, day })
      .orderBy(
        `CASE t.status WHEN 'IN_PROGRESS' THEN 0 WHEN 'CALLED' THEN 1 WHEN 'WAITING' THEN 2 WHEN 'SKIPPED' THEN 3 WHEN 'COMPLETED' THEN 4 ELSE 5 END`,
        'ASC',
      )
      .addOrderBy('t.createdAt', 'ASC')
      .getMany();
    return rows.map(presentTicket);
  }

  /**
   * Today's unfinished tickets of these patients with the number of people before each, for the patient bot. The order is
   * the doctor's own (`TURN_SQL`).
   */
  async placesOf(patientIds: string[]): Promise<QueuePlace[]> {
    if (!patientIds.length) return [];
    return this.dataSource.query<QueuePlace[]>(
      `WITH line AS (
         SELECT t.id, row_number() OVER (PARTITION BY t.doctor_id, CASE WHEN t.doctor_id IS NULL THEN t.department_id END, t.branch_id
                                         ORDER BY ${TURN_SQL}, t.appointment_at, t.created_at, t.id) - 1 AS ahead
           FROM queue_tickets t WHERE t.queue_date = $2 AND t.status = 'WAITING')
       SELECT t.ticket_number AS "ticketNumber", t.status, t.branch_id AS "branchId", COALESCE(doc.room_number, t.room_number) AS "roomNumber",
              dep.name AS "departmentName", line.ahead::int AS ahead
         FROM queue_tickets t
         JOIN departments dep ON dep.id = t.department_id
         LEFT JOIN doctors doc ON doc.id = t.doctor_id
         LEFT JOIN line ON line.id = t.id
        WHERE t.patient_id = ANY($1::uuid[]) AND t.queue_date = $2 AND t.status IN ('WAITING', 'CALLED', 'IN_PROGRESS', 'SKIPPED')
        ORDER BY t.created_at, t.id`,
      [patientIds, await this.today()],
    );
  }

  /** Numbers of today's waiting tickets of a doctor, in the order they are to be called. */
  async waitingOrder(doctorId: string): Promise<string[]> {
    const rows = await this.dataSource.query<{ number: string }[]>(
      `SELECT t.ticket_number AS number FROM queue_tickets t WHERE t.doctor_id = $1 AND t.queue_date = $2 AND t.status = 'WAITING'
        ORDER BY ${TURN_SQL}, t.appointment_at, t.created_at, t.id`,
      [doctorId, await this.today()],
    );
    return rows.map((r) => r.number);
  }

  /** Anonymous: the branch comes from the screen's address (`?branch=CODE`). */
  async publicBoard(query: BoardQueryDto): Promise<QueueBoard> {
    const branch = await this.branches.forBoard(query.branch);
    if (!branch) {
      throw query.branch
        ? new NotFoundException({ code: ERROR_CODES.BRANCH_UNKNOWN, message: 'Unknown or closed branch' })
        : new BadRequestException({ code: ERROR_CODES.BRANCH_REQUIRED, message: 'Add the branch code to the address of the screen' });
    }
    const board = await runInBranch(branch.id, () => this.board(query));
    return { ...board, branch: { id: branch.id, code: branch.code, name: branch.name } };
  }

  async board(query: BoardQueryDto): Promise<QueueBoard> {
    const settings = await this.settings.getAll();
    const day = dateInTz(settings.timezone);
    const base = () => {
      const qb = this.dataSource
        .getRepository(QueueTicket)
        .createQueryBuilder('t')
        .leftJoinAndSelect('t.department', 'dep')
        .leftJoinAndSelect('t.doctor', 'doc')
        .leftJoin('doc.user', 'du')
        .addSelect(['du.id', 'du.firstName', 'du.lastName'])
        .where('t.queueDate = :day', { day });
      if (query.departmentId) qb.andWhere('t.departmentId = :dep', { dep: query.departmentId });
      return qb;
    };
    const [current, waiting] = await Promise.all([
      base()
        .andWhere('t.status IN (:...st)', { st: [QueueStatus.CALLED, QueueStatus.IN_PROGRESS] })
        .orderBy('t.calledAt', 'DESC', 'NULLS LAST')
        .take(QUEUE_BOARD_LIMITS.CURRENT)
        .getMany(),
      base()
        .andWhere('t.status = :w', { w: QueueStatus.WAITING })
        .addSelect(TURN_SQL, 'turn')
        .orderBy('turn', 'ASC')
        .addOrderBy('t.appointmentAt', 'ASC')
        .addOrderBy('t.createdAt', 'ASC')
        .take(QUEUE_BOARD_LIMITS.WAITING)
        .getMany(),
    ]);
    return {
      current: current.map((t) => ({
        ticketNumber: t.ticketNumber,
        roomNumber: t.roomNumber,
        departmentName: t.department?.name ?? '',
        doctorName: shortDoctorName(t.doctor?.user),
        calledAt: (t.calledAt ?? t.updatedAt).toISOString(),
        status: t.status as 'CALLED' | 'IN_PROGRESS',
      })),
      waiting: waiting.map((t) => ({
        ticketNumber: t.ticketNumber,
        departmentName: t.department?.name ?? '',
        roomNumber: t.doctor?.roomNumber ?? t.roomNumber,
      })),
      settings: {
        hospitalName: settings.hospitalName,
        voiceAnnouncements: settings.voiceAnnouncements,
        announcementLanguage: settings.announcementLanguage,
      },
      serverTime: new Date().toISOString(),
    };
  }

  async findOne(id: string, user: AuthUser): Promise<QueueTicket> {
    const ticket = await this.loadTicket(id);
    if (!hasAnyPermission(user, QUEUE_READERS) && (!user.doctorId || ticket.doctorId !== user.doctorId)) {
      throw new ForbiddenException('Not your patient');
    }
    return presentTicket(ticket);
  }

  private async loadTicket(id: string): Promise<QueueTicket> {
    const ticket = await ticketQuery(this.dataSource.manager).where('t.id = :id', { id }).getOne();
    if (!ticket) throw new NotFoundException('Queue ticket not found');
    return ticket;
  }

  call(id: string, user: AuthUser, meta: RequestMeta) {
    return this.transition(id, QueueCommand.CALL, user, meta);
  }
  start(id: string, user: AuthUser, meta: RequestMeta) {
    return this.transition(id, QueueCommand.START, user, meta);
  }
  complete(id: string, user: AuthUser, meta: RequestMeta, notes: VisitNotes) {
    return this.transition(id, QueueCommand.COMPLETE, user, meta, { notes });
  }
  skip(id: string, user: AuthUser, meta: RequestMeta) {
    return this.transition(id, QueueCommand.SKIP, user, meta);
  }
  requeue(id: string, user: AuthUser, meta: RequestMeta) {
    return this.transition(id, QueueCommand.REQUEUE, user, meta);
  }
  restore(id: string, user: AuthUser, meta: RequestMeta) {
    return this.transition(id, QueueCommand.RESTORE, user, meta);
  }
  cancel(id: string, user: AuthUser, meta: RequestMeta, reason?: string) {
    return this.transition(id, QueueCommand.CANCEL, user, meta, { reason });
  }
  transfer(id: string, user: AuthUser, meta: RequestMeta, targetDoctorId: string) {
    return this.transition(id, QueueCommand.TRANSFER, user, meta, { targetDoctorId });
  }

  /**
   * Creates one WAITING ticket per doctor group inside the caller's transaction, numbered by the department prefix of
   * the group's first service. Counters are taken in a stable (prefix) order so concurrent registrations cannot deadlock.
   */
  async issueTickets(manager: EntityManager, input: IssueTicketsInput): Promise<QueueTicket[]> {
    const prefixOf = (group: TicketGroup): string => group.lines[0].service.department!.queuePrefix;
    const groups = [...input.groups].sort((a, b) => prefixOf(a).localeCompare(prefixOf(b)));
    const ticketRepo = manager.getRepository(QueueTicket);
    const tickets: QueueTicket[] = [];
    const booked = await this.bookedTimes(manager, input.paymentId);
    for (const group of groups) {
      const department = group.lines[0].service.department!;
      const number = await this.queueNumbers.next(manager, input.queueDate, department.queuePrefix);
      const ticket = await ticketRepo.save(
        ticketRepo.create({
          ticketNumber: number.ticketNumber,
          prefix: number.prefix,
          sequence: number.sequence,
          queueDate: input.queueDate,
          status: QueueStatus.WAITING,
          patientId: input.patientId,
          doctorId: group.doctor.id,
          departmentId: department.id,
          paymentId: input.paymentId,
          roomNumber: group.doctor.roomNumber,
          appointmentAt: booked.get(group.doctor.id) ?? null,
          createdById: input.createdById,
          contractUsageId: input.contractUsageId ?? null,
        }),
      );
      await manager.getRepository(QueueTicketService).insert(
        group.lines.map((line) => ({
          ticketId: ticket.id,
          serviceId: line.service.id,
          paymentItemId: line.paymentItemId,
          contractItemId: line.contractItemId ?? null,
          serviceName: line.serviceName,
        })),
      );
      tickets.push(ticket);
    }
    return tickets;
  }

  /** Doctor → booked time, for the appointments this payment belongs to (also when its tickets are issued again). */
  private async bookedTimes(manager: EntityManager, paymentId: string): Promise<Map<string, Date>> {
    const rows = await manager.getRepository(Appointment).find({ where: { paymentId }, select: { id: true, doctorId: true, startsAt: true } });
    return new Map(rows.map((a) => [a.doctorId, a.startsAt]));
  }

  /** 409 when the ticket was cancelled together with its payment or package contract (`restoreBlock`). */
  private async assertRestorable(manager: EntityManager, ticket: QueueTicket): Promise<void> {
    if (!ticket.paymentId) return;
    const payment = await manager
      .getRepository(Payment)
      .findOne({ where: { id: ticket.paymentId }, relations: { patientContract: true }, withDeleted: true });
    const block = restoreBlock(payment, payment?.patientContract?.status ?? null);
    if (block) throw new ConflictException(block);
  }

  /** Cancels open tickets of a payment (used by payment cancel / full refund) inside the caller's transaction. */
  async cancelTicketsOfPayment(
    manager: EntityManager,
    paymentId: string,
    statuses: QueueStatus[],
    reason: string,
  ): Promise<QueueTicket[]> {
    const tickets = await manager
      .getRepository(QueueTicket)
      .createQueryBuilder('t')
      .setLock('pessimistic_write')
      .where('t.paymentId = :paymentId AND t.status IN (:...statuses)', { paymentId, statuses })
      .getMany();
    for (const t of tickets) {
      if (t.status === QueueStatus.IN_PROGRESS) await this.visits.cancel(manager, t.id);
      t.status = QueueStatus.CANCELLED;
      t.cancelReason = reason;
      await manager.getRepository(QueueTicket).update(t.id, { status: QueueStatus.CANCELLED, cancelReason: reason });
    }
    await releaseContractUsage(manager, tickets.map((t) => t.id));
    return tickets;
  }

  /**
   * Payment edit with new services: removes the payment's tickets (and their service rows, FK cascade) inside the
   * caller's transaction so new ones can be issued. Only for tickets never called and without a visit — the caller
   * checks that first; this re-checks under the row locks.
   */
  async deleteUnstartedTicketsOfPayment(manager: EntityManager, paymentId: string): Promise<QueueTicket[]> {
    const tickets = await manager
      .getRepository(QueueTicket)
      .createQueryBuilder('t')
      .setLock('pessimistic_write')
      .where('t.paymentId = :paymentId', { paymentId })
      .orderBy('t.id', 'ASC')
      .getMany();
    if (!tickets.length) return [];
    const ids = tickets.map((t) => t.id);
    const visited = await manager.getRepository(Visit).exists({ where: { queueTicketId: In(ids) } });
    if (visited || tickets.some((t) => ![QueueStatus.WAITING, QueueStatus.CANCELLED].includes(t.status))) {
      throw new ConflictException({ code: 'TICKETS_IN_PROGRESS', message: 'A ticket of this payment was already called or visited' });
    }
    await manager.getRepository(QueueTicket).delete(ids);
    return tickets;
  }

  emitUpdated(tickets: QueueTicket[]): void {
    for (const t of tickets) {
      this.realtime.queueUpdated({
        ticketId: t.id,
        ticketNumber: t.ticketNumber,
        status: t.status,
        doctorId: t.doctorId,
        departmentId: t.departmentId,
      });
    }
  }

  /** Unfinished tickets of the previous LEFTOVER_DAYS days (paid, patient not seen). */
  async leftovers(): Promise<QueueTicket[]> {
    const today = await this.today();
    const from = shiftDate(today, -(await this.settings.getReceiptValidityDays()));
    const rows = await ticketQuery(this.dataSource.manager)
      .where('t.queueDate < :today AND t.queueDate >= :from AND t.status IN (:...st)', { today, from, st: LEFTOVER_STATUSES })
      .orderBy('t.queueDate', 'DESC')
      .addOrderBy('t.sequence', 'ASC')
      .getMany();
    return rows.map(presentTicket);
  }

  /**
   * Moves an unfinished ticket of a previous day into today's queue with a new number of today's counter.
   * The payment, its services and the contract usage stay untouched, so the payment remains on its own day in reports.
   */
  async moveToToday(id: string, user: AuthUser, meta: RequestMeta): Promise<QueueTicket> {
    if (!hasAnyPermission(user, ['APPOINTMENTS_MANAGE'])) throw new ForbiddenException('You cannot manage the queue');
    const today = await this.today();
    const from = shiftDate(today, -(await this.settings.getReceiptValidityDays()));
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(QueueTicket);
      const ticket = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!ticket) throw new NotFoundException('Queue ticket not found');
      if (ticket.queueDate >= today) throw new BadRequestException("Ticket is already in today's queue");
      if (ticket.queueDate < from) throw new BadRequestException('The receipt validity period has passed');
      if (!LEFTOVER_STATUSES.includes(ticket.status)) throw new ConflictException(`Cannot move a ticket in status ${ticket.status}`);
      const before = { queueDate: ticket.queueDate, ticketNumber: ticket.ticketNumber, status: ticket.status };
      if (ticket.status === QueueStatus.IN_PROGRESS) await this.visits.cancel(manager, ticket.id);
      const number = await this.queueNumbers.next(manager, today, ticket.prefix);
      ticket.ticketNumber = number.ticketNumber;
      ticket.sequence = number.sequence;
      ticket.queueDate = today;
      // The patient joins today's queue now: waiting time, the order and the average wait of the day count from here
      ticket.createdAt = new Date();
      ticket.status = QueueStatus.WAITING;
      ticket.calledAt = null;
      ticket.calledCount = 0;
      ticket.calledById = null;
      ticket.startedAt = null;
      ticket.completedAt = null;
      ticket.cancelReason = null;
      await repo.save(ticket);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.QUEUE_STATUS,
          module: AUDIT_MODULES.QUEUES,
          entity: 'QueueTicket',
          entityId: ticket.id,
          oldValue: before,
          newValue: { queueDate: ticket.queueDate, ticketNumber: ticket.ticketNumber, status: ticket.status },
          description: `Ticket ${before.ticketNumber} (${before.queueDate}) moved to today as ${ticket.ticketNumber}`,
          meta,
        },
        manager,
      );
    });
    const fresh = presentTicket(await this.loadTicket(id));
    this.emitUpdated([fresh]);
    return fresh;
  }

  private async transition(
    id: string,
    command: QueueCommand,
    user: AuthUser,
    meta: RequestMeta,
    options: TransitionOptions = {},
  ): Promise<QueueTicket> {
    const previousDoctorId = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(QueueTicket);
      const ticket = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!ticket) throw new NotFoundException('Queue ticket not found');
      if (!canRunQueueCommand(user, command, ticket.doctorId)) {
        throw new ForbiddenException(
          VISIT_COMMANDS.includes(command) ? 'Only the doctor of this ticket (or the super admin) can start or complete the visit' : 'You can only manage your own queue',
        );
      }
      let status: QueueStatus;
      try {
        status = nextStatus(command, ticket.status);
      } catch (error) {
        if (error instanceof InvalidQueueTransitionError) throw new ConflictException(error.message);
        throw error;
      }
      const before = { status: ticket.status, doctorId: ticket.doctorId, roomNumber: ticket.roomNumber };
      const oldDoctorId = ticket.doctorId;
      const now = new Date();
      ticket.status = status;

      switch (command) {
        case QueueCommand.CALL: {
          const doctor = ticket.doctorId ? await manager.getRepository(Doctor).findOne({ where: { id: ticket.doctorId } }) : null;
          ticket.roomNumber = doctor?.roomNumber ?? ticket.roomNumber;
          ticket.calledAt = now;
          ticket.calledCount += 1;
          ticket.calledById = user.id;
          break;
        }
        case QueueCommand.START: {
          if (!ticket.doctorId) throw new BadRequestException('Ticket has no doctor assigned');
          const busy = await repo
            .createQueryBuilder('t')
            .where('t.doctorId = :d AND t.status = :s AND t.id <> :id AND t.queueDate = :qd', { d: ticket.doctorId, s: QueueStatus.IN_PROGRESS, id, qd: ticket.queueDate })
            .getExists();
          if (busy) throw new ConflictException('Finish the current patient before starting the next one');
          ticket.startedAt = now;
          await this.visits.start(manager, ticket, ticket.doctorId);
          break;
        }
        case QueueCommand.COMPLETE:
          ticket.completedAt = now;
          await this.visits.complete(manager, ticket.id, options.notes ?? {});
          break;
        case QueueCommand.CANCEL:
          ticket.cancelReason = options.reason ?? null;
          if (before.status === QueueStatus.IN_PROGRESS) await this.visits.cancel(manager, ticket.id);
          await releaseContractUsage(manager, [ticket.id]);
          break;
        case QueueCommand.RESTORE: {
          const today = await this.today();
          const from = shiftDate(today, -LEFTOVER_DAYS);
          if (ticket.queueDate < from) throw new BadRequestException(`Only tickets of the last ${LEFTOVER_DAYS} days can be restored`);
          await this.assertRestorable(manager, ticket);
          ticket.cancelReason = null;
          ticket.startedAt = null;
          ticket.completedAt = null;
          try {
            await reapplyContractUsage(manager, [ticket.id]);
          } catch (error) {
            if (error instanceof ContractCapacityError) throw new ConflictException('The contract has no remaining quantity for these services, so the ticket cannot be restored');
            throw error;
          }
          break;
        }
        case QueueCommand.TRANSFER:
          await this.assertCanTransfer(manager, ticket, options.targetDoctorId!);
          break;
        default:
          break;
      }

      await repo.save(ticket);
      await this.audit.log(
        {
          userId: user.id,
          action: command === QueueCommand.CALL ? AuditAction.QUEUE_CALL : AuditAction.QUEUE_STATUS,
          module: AUDIT_MODULES.QUEUES,
          entity: 'QueueTicket',
          entityId: ticket.id,
          oldValue: before,
          newValue: { status: ticket.status, doctorId: ticket.doctorId, roomNumber: ticket.roomNumber, reason: options.reason ?? undefined },
          description: `Ticket ${ticket.ticketNumber}: ${command}`,
          meta,
        },
        manager,
      );
      return oldDoctorId;
    });

    const fresh = presentTicket(await this.loadTicket(id));
    this.emitUpdated([fresh]);
    if (previousDoctorId && previousDoctorId !== fresh.doctorId) {
      this.realtime.queueUpdated({
        ticketId: fresh.id,
        ticketNumber: fresh.ticketNumber,
        status: fresh.status,
        doctorId: previousDoctorId,
        departmentId: fresh.departmentId,
      });
    }
    if (command === QueueCommand.CALL) {
      this.realtime.queueCalled({
        ticketId: fresh.id,
        ticketNumber: fresh.ticketNumber,
        roomNumber: fresh.roomNumber,
        doctorName: shortDoctorName(fresh.doctor?.user),
        departmentName: fresh.department?.name ?? '',
        calledAt: (fresh.calledAt ?? new Date()).toISOString(),
        calledCount: fresh.calledCount,
        doctorId: fresh.doctorId,
      });
      this.events.emitCalled({ patientId: fresh.patientId, ticketNumber: fresh.ticketNumber, roomNumber: fresh.roomNumber });
    }
    return fresh;
  }

  private async assertCanTransfer(manager: EntityManager, ticket: QueueTicket, doctorId: string): Promise<void> {
    const doctor = await manager.getRepository(Doctor).findOne({ where: { id: doctorId }, relations: { user: true } });
    if (!doctor || doctor.user?.status !== UserStatus.ACTIVE) throw new BadRequestException('Target doctor is not active');
    if (!doctor.isAvailable) throw new BadRequestException('Target doctor is not accepting patients');
    const serviceIds = (
      await manager.query<{ service_id: string }[]>('SELECT service_id FROM queue_ticket_services WHERE ticket_id = $1', [ticket.id])
    ).map((r) => r.service_id);
    if (serviceIds.length) {
      const provided = await manager
        .getRepository(DoctorService)
        .createQueryBuilder('ds')
        .where('ds.doctorId = :doctorId AND ds.serviceId IN (:...serviceIds)', { doctorId, serviceIds })
        .getCount();
      if (provided !== serviceIds.length) throw new BadRequestException('Target doctor does not provide all services of this ticket');
    }
    ticket.doctorId = doctorId;
    ticket.roomNumber = doctor.roomNumber;
    delete ticket.doctor;
  }
}
