import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Brackets, DataSource, EntityManager } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike } from '../../common/dto/pagination-query.dto';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { pickUserRef } from '../../common/utils/person.util';
import { dateInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { approverAllowed, commandAllowed, ReportCommand } from '../lab-reports/domain/report-rules';
import { ReasonDto } from '../lab-reports/dto/lab-report.dto';
import type { LabReportStatus } from '../lab-reports/entities/lab-report.entity';
import { Contract } from '../payments/entities/contract.entity';
import { formatActNumber } from '../sampling-acts/domain/act-rules';
import { SettingsService } from '../settings/settings.service';
import { CertificatePdfService } from './certificate-pdf.service';
import { addMonths, outcome } from './domain/training-rules';
import { CertificateQueryDto, CertificateState, CreateGroupDto, GroupQueryDto, ParticipantDto, SaveGroupDto } from './dto/hygiene-training.dto';
import { HygieneGroup, HygieneParticipant, HygieneProgram } from './entities/hygiene-training.entity';

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface GroupListItem {
  id: string;
  groupNumber: string;
  programName: string;
  organization: string | null;
  startsOn: string;
  endsOn: string;
  status: LabReportStatus;
  participants: number;
  passed: number;
}

export type ParticipantView = Pick<
  HygieneParticipant,
  'id' | 'fullName' | 'birthDate' | 'job' | 'attended' | 'correct' | 'total' | 'passed' | 'certificateNumber' | 'issuedOn' | 'validUntil' | 'revokedAt' | 'revokeReason'
>;

export interface GroupView
  extends Pick<
    HygieneGroup,
    | 'id'
    | 'groupNumber'
    | 'programId'
    | 'programName'
    | 'hours'
    | 'passPercent'
    | 'contractId'
    | 'organization'
    | 'trainerName'
    | 'startsOn'
    | 'endsOn'
    | 'note'
    | 'status'
    | 'certificateTitle'
    | 'certificateText'
    | 'submittedAt'
    | 'approvedAt'
    | 'returnReason'
  > {
  createdBy: UserRef;
  submittedBy: UserRef;
  approvedBy: UserRef;
  participants: ParticipantView[];
}

export interface CertificateListItem {
  id: string;
  groupId: string;
  certificateNumber: string;
  fullName: string;
  birthDate: string | null;
  job: string | null;
  organization: string | null;
  programName: string;
  issuedOn: string;
  validUntil: string | null;
  state: CertificateState;
  revokeReason: string | null;
}

/** "Expiring" in the certificate list: ends within this many days. */
const EXPIRING_DAYS = 30;

/** Groups of hygiene training: participants, test results, approval by a second person, numbered certificates. */
@Injectable()
export class HygieneGroupsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly pdf: CertificatePdfService,
  ) {}

  async findAll(query: GroupQueryDto): Promise<Paginated<GroupListItem>> {
    const qb = this.dataSource.getRepository(HygieneGroup).createQueryBuilder('g');
    if (query.status?.length) qb.andWhere('g.status IN (:...statuses)', { statuses: query.status });
    if (query.dateFrom) qb.andWhere('g.startsOn >= :from', { from: query.dateFrom });
    if (query.dateTo) qb.andWhere('g.startsOn <= :to', { to: query.dateTo });
    if (query.search) {
      const s = `%${escapeLike(query.search)}%`;
      qb.andWhere(
        new Brackets((w) => {
          for (const c of ['g.groupNumber', 'g.programName', 'g.organization']) w.orWhere(`${c} ILIKE :s ESCAPE '\\'`, { s });
          w.orWhere(`EXISTS (SELECT 1 FROM hygiene_participants hp WHERE hp.group_id = g.id AND hp.full_name ILIKE :s ESCAPE '\\')`, { s });
        }),
      );
    }
    const [rows, total] = await qb.orderBy('g.startsOn', query.sortOrder).addOrderBy('g.groupNumber', query.sortOrder).skip(query.skip).take(query.limit).getManyAndCount();
    const counts: { id: string; participants: number; passed: number }[] = rows.length
      ? await this.dataSource.query(
          `SELECT group_id AS id, count(*)::int AS participants, count(*) FILTER (WHERE passed)::int AS passed FROM hygiene_participants WHERE group_id = ANY($1::uuid[]) GROUP BY 1`,
          [rows.map((r) => r.id)],
        )
      : [];
    const countOf = new Map(counts.map((c) => [c.id, c]));
    return paginated(
      rows.map(({ id, groupNumber, programName, organization, startsOn, endsOn, status }) => ({
        id,
        groupNumber,
        programName,
        organization,
        startsOn,
        endsOn,
        status,
        participants: countOf.get(id)?.participants ?? 0,
        passed: countOf.get(id)?.passed ?? 0,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async findOne(id: string, manager: EntityManager = this.dataSource.manager): Promise<GroupView> {
    const qb = manager.getRepository(HygieneGroup).createQueryBuilder('g').leftJoinAndSelect('g.participants', 'p').where('g.id = :id', { id }).orderBy('p.position', 'ASC');
    for (const [relation, alias] of [['createdBy', 'cb'], ['submittedBy', 'sb'], ['approvedBy', 'ab']]) {
      qb.leftJoin(`g.${relation}`, alias).addSelect([`${alias}.id`, `${alias}.firstName`, `${alias}.lastName`]);
    }
    const g = await qb.getOne();
    if (!g) throw new NotFoundException('Training group not found');
    const { program: _program, createdAt: _createdAt, updatedAt: _updatedAt, createdById: _c, submittedById: _s, approvedById: _a, participants, ...rest } = g;
    return {
      ...rest,
      createdBy: pickUserRef(g.createdBy),
      submittedBy: pickUserRef(g.submittedBy),
      approvedBy: pickUserRef(g.approvedBy),
      participants: (participants ?? []).map(({ groupId: _groupId, position: _position, revokedById: _revokedById, group: _group, revokedBy: _revokedBy, ...p }) => p),
    };
  }

  async create(dto: CreateGroupDto, user: AuthUser, meta: RequestMeta): Promise<GroupView> {
    const today = dateInTz(await this.settings.getTimezone());
    const { programId, participants, ...header } = dto;
    const id = await this.dataSource.transaction(async (manager) => {
      const program = await manager.getRepository(HygieneProgram).findOne({ where: { id: programId, isActive: true } });
      if (!program) throw new BadRequestException('O‘quv dasturi topilmadi');
      const groups = manager.getRepository(HygieneGroup);
      const saved = await groups.save(
        groups.create({
          ...(await this.checkHeader(manager, header)),
          groupNumber: formatActNumber(Number(today.slice(0, 4)), await this.nextNumbers(manager, 'GROUP', today, 1)),
          programId,
          programName: program.name,
          hours: program.hours,
          passPercent: program.passPercent,
          createdById: user.id,
        }),
      );
      await this.writeParticipants(manager, saved, participants);
      await this.log(manager, user, meta, AuditAction.CREATE, saved.id, `Hygiene training group ${saved.groupNumber}: ${program.name}`, { ...header, participants: participants.length });
      return saved.id;
    });
    return this.findOne(id);
  }

  async save(id: string, dto: SaveGroupDto, user: AuthUser, meta: RequestMeta): Promise<GroupView> {
    const { participants, ...header } = dto;
    await this.dataSource.transaction(async (manager) => {
      const group = await this.lock(manager, id, 'save');
      await manager.getRepository(HygieneGroup).update(id, { ...(await this.checkHeader(manager, header)), updatedAt: new Date() });
      await this.writeParticipants(manager, group, participants);
      await this.log(manager, user, meta, AuditAction.UPDATE, id, `Hygiene training group saved: ${group.groupNumber}`, {
        ...header,
        participants: participants.map(({ fullName, attended, correct, total, passed }) => ({ fullName, attended, correct, total, passed })),
      });
    });
    return this.findOne(id);
  }

  async submit(id: string, user: AuthUser, meta: RequestMeta): Promise<GroupView> {
    const today = dateInTz(await this.settings.getTimezone());
    await this.dataSource.transaction(async (manager) => {
      const group = await this.lock(manager, id, 'submit');
      if (group.endsOn > today) throw new BadRequestException({ message: 'O‘qish hali tugamagan', code: 'TRAINING_NOT_FINISHED' });
      const rows = await manager.getRepository(HygieneParticipant).find({ where: { groupId: id }, order: { position: 'ASC' } });
      if (!rows.length) throw new BadRequestException({ message: 'Qatnashchilar kiritilmagan', code: 'TRAINING_INCOMPLETE' });
      const open = rows.filter((r) => r.passed === null);
      if (open.length) throw new BadRequestException({ message: `Natija kiritilmagan: ${open.map((r) => r.fullName).join(', ')}`, code: 'TRAINING_INCOMPLETE' });
      await manager.getRepository(HygieneGroup).update(id, { status: 'SUBMITTED', submittedAt: new Date(), submittedById: user.id, returnReason: null });
      await this.log(manager, user, meta, AuditAction.UPDATE, id, `Hygiene training group sent for approval: ${group.groupNumber}`, { status: 'SUBMITTED' });
    });
    return this.findOne(id);
  }

  async returnForCorrection(id: string, dto: ReasonDto, user: AuthUser, meta: RequestMeta): Promise<GroupView> {
    await this.dataSource.transaction(async (manager) => {
      const group = await this.lock(manager, id, 'return');
      await manager.getRepository(HygieneGroup).update(id, { status: 'DRAFT', returnReason: dto.reason });
      await this.log(manager, user, meta, AuditAction.UPDATE, id, `Hygiene training group returned: ${group.groupNumber}`, { status: 'DRAFT', reason: dto.reason });
    });
    return this.findOne(id);
  }

  /** Numbers the certificates of everyone who passed. The form and the validity are taken from the program now. */
  async approve(id: string, user: AuthUser, meta: RequestMeta): Promise<GroupView> {
    const today = dateInTz(await this.settings.getTimezone());
    await this.dataSource.transaction(async (manager) => {
      const group = await this.lock(manager, id, 'approve');
      if (!approverAllowed(user, group.submittedById)) throw new ForbiddenException({ message: 'The person who sent the group cannot approve it', code: 'SAME_PERSON' });
      const program = await manager.getRepository(HygieneProgram).findOneOrFail({ where: { id: group.programId } });
      const participants = manager.getRepository(HygieneParticipant);
      const passed = await participants.find({ where: { groupId: id, passed: true }, order: { position: 'ASC' } });
      if (passed.length) {
        if (!program.certificateTitle) throw new ConflictException({ message: 'Dasturda guvohnoma shakli kiritilmagan', code: 'CERTIFICATE_FORM_MISSING' });
        const year = Number(today.slice(0, 4));
        const first = await this.nextNumbers(manager, 'CERTIFICATE', today, passed.length);
        const validUntil = program.validityMonths ? addMonths(today, program.validityMonths) : null;
        for (const [i, p] of passed.entries()) await participants.update(p.id, { certificateNumber: formatActNumber(year, first + i), issuedOn: today, validUntil });
      }
      await manager.getRepository(HygieneGroup).update(id, {
        status: 'APPROVED',
        approvedAt: new Date(),
        approvedById: user.id,
        certificateTitle: program.certificateTitle,
        certificateText: program.certificateText,
      });
      await this.log(manager, user, meta, AuditAction.UPDATE, id, `Hygiene training group approved: ${group.groupNumber}`, { status: 'APPROVED', certificates: passed.length });
    });
    return this.findOne(id);
  }

  /** A draft never has certificates, so nothing issued is lost. */
  async remove(id: string, user: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    await this.dataSource.transaction(async (manager) => {
      const group = await this.lock(manager, id, 'delete');
      const names = (await manager.getRepository(HygieneParticipant).find({ where: { groupId: id }, order: { position: 'ASC' } })).map((p) => p.fullName);
      await manager.getRepository(HygieneGroup).delete(id);
      await this.log(manager, user, meta, AuditAction.DELETE, id, `Hygiene training draft deleted: ${group.groupNumber}`, { programName: group.programName, organization: group.organization, participants: names });
    });
    return { ok: true };
  }

  async certificates(query: CertificateQueryDto): Promise<Paginated<CertificateListItem>> {
    const today = dateInTz(await this.settings.getTimezone());
    const soon = new Date(Date.parse(today) + EXPIRING_DAYS * 86_400_000).toISOString().slice(0, 10);
    const params: unknown[] = [today, soon];
    const where: string[] = [];
    if (query.state) where.push(`c.state = $${params.push(query.state)}`);
    if (query.search) {
      const n = params.push(`%${escapeLike(query.search)}%`);
      where.push(`(${['"certificateNumber"', '"fullName"', 'organization'].map((c) => `c.${c} ILIKE $${n} ESCAPE '\\'`).join(' OR ')})`);
    }
    const source = `
      FROM (SELECT p.id, p.group_id AS "groupId", p.certificate_number AS "certificateNumber", p.full_name AS "fullName", p.birth_date::text AS "birthDate", p.job,
                   g.organization, g.program_name AS "programName", p.issued_on::text AS "issuedOn", p.valid_until::text AS "validUntil", p.revoke_reason AS "revokeReason",
                   CASE WHEN p.revoked_at IS NOT NULL THEN 'REVOKED' WHEN p.valid_until < $1::date THEN 'EXPIRED' WHEN p.valid_until <= $2::date THEN 'EXPIRING' ELSE 'VALID' END AS state
              FROM hygiene_participants p JOIN hygiene_groups g ON g.id = p.group_id
             WHERE p.certificate_number IS NOT NULL) c
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`;
    // Those to call back for a new training come first by end date; otherwise the newest certificate is first.
    const order = query.state === 'EXPIRING' ? '"validUntil", "certificateNumber"' : '"issuedOn" DESC, "certificateNumber" DESC';
    const [{ n: total }] = await this.dataSource.query<{ n: number }[]>(`SELECT count(*)::int AS n ${source}`, params);
    const rows = await this.dataSource.query<CertificateListItem[]>(`SELECT c.* ${source} ORDER BY ${order} LIMIT ${query.limit} OFFSET ${query.skip}`, params);
    return paginated(rows, total, query.page, query.limit);
  }

  /** A wrong or misused certificate: the number stays taken and is shown as revoked. */
  async revokeCertificate(participantId: string, dto: ReasonDto, user: AuthUser, meta: RequestMeta): Promise<GroupView> {
    const groupId = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(HygieneParticipant);
      const p = await repo.findOne({ where: { id: participantId }, lock: { mode: 'pessimistic_write' } });
      if (!p?.certificateNumber) throw new NotFoundException('Certificate not found');
      if (p.revokedAt) throw new ConflictException({ message: 'The certificate is already revoked', code: 'REPORT_STATUS' });
      await repo.update(p.id, { revokedAt: new Date(), revokedById: user.id, revokeReason: dto.reason });
      await this.log(manager, user, meta, AuditAction.UPDATE, p.groupId, `Hygiene training certificate revoked: ${p.certificateNumber}`, { certificateNumber: p.certificateNumber, fullName: p.fullName, reason: dto.reason });
      return p.groupId;
    });
    return this.findOne(groupId);
  }

  /** The valid certificates of a group, or one of them, one page each. */
  async file(groupId: string, participantId?: string): Promise<{ name: string; mime: string; data: Buffer }> {
    const group = await this.findOne(groupId);
    const rows = group.participants.filter((p) => p.certificateNumber && !p.revokedAt && (!participantId || p.id === participantId));
    if (!rows.length) throw new NotFoundException('Certificate not found');
    const number = participantId ? rows[0].certificateNumber! : group.groupNumber;
    return { name: `guvohnoma-${number.replace('/', '-')}.pdf`, mime: 'application/pdf', data: await this.pdf.render(group, rows) };
  }

  private async checkHeader(manager: EntityManager, header: Omit<SaveGroupDto, 'participants'>) {
    if (header.startsOn > header.endsOn) throw new BadRequestException('Tugash sanasi boshlanish sanasidan oldin bo‘lishi mumkin emas');
    const contract = header.contractId ? await manager.getRepository(Contract).findOne({ where: { id: header.contractId } }) : null;
    if (header.contractId && !contract) throw new BadRequestException('Shartnoma topilmadi');
    return { ...header, contractId: contract?.id ?? null, organization: header.organization ?? contract?.organization ?? null, note: header.note ?? null };
  }

  private async writeParticipants(manager: EntityManager, group: HygieneGroup, participants: ParticipantDto[]): Promise<void> {
    const rows = participants.map((p, i) => {
      const correct = p.correct ?? null;
      const total = p.total ?? null;
      if ((correct === null) !== (total === null) || (correct !== null && correct > total!)) {
        throw new BadRequestException({ message: `«${p.fullName}»: to‘g‘ri javoblar va savollar sonini tekshiring`, code: 'TRAINING_SCORE' });
      }
      const result = { attended: p.attended ?? true, correct, total, passed: p.passed ?? null };
      return { groupId: group.id, position: i + 1, fullName: p.fullName, birthDate: p.birthDate ?? null, job: p.job ?? null, ...result, passed: outcome(result, group.passPercent) };
    });
    const repo = manager.getRepository(HygieneParticipant);
    await repo.delete({ groupId: group.id });
    if (rows.length) await repo.insert(rows);
  }

  private async lock(manager: EntityManager, id: string, command: ReportCommand): Promise<HygieneGroup> {
    const group = await manager.getRepository(HygieneGroup).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!group) throw new NotFoundException('Training group not found');
    if (!commandAllowed(group.status, command)) throw new ConflictException({ message: `Not possible for a ${group.status} group`, code: 'REPORT_STATUS' });
    return group;
  }

  /** Reserves `count` numbers and returns the first. The counter row stays locked until commit, so there are no gaps or repeats. */
  private async nextNumbers(manager: EntityManager, kind: 'GROUP' | 'CERTIFICATE', today: string, count: number): Promise<number> {
    const rows: { last_number: number }[] = await manager.query(
      `INSERT INTO hygiene_counters (kind, year, last_number) VALUES ($1, $2, $3)
       ON CONFLICT (kind, year) DO UPDATE SET last_number = hygiene_counters.last_number + $3
       RETURNING last_number`,
      [kind, Number(today.slice(0, 4)), count],
    );
    return Number(rows[0].last_number) - count + 1;
  }

  private log(manager: EntityManager, user: AuthUser, meta: RequestMeta, action: AuditAction, id: string, description: string, value: Record<string, unknown>): Promise<void> {
    return this.audit.log({ userId: user.id, action, module: AUDIT_MODULES.HYGIENE_TRAINING, entity: 'HygieneGroup', entityId: id, newValue: value, description, meta }, manager);
  }
}
