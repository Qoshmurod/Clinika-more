import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Brackets, DataSource, EntityManager, In, SelectQueryBuilder } from 'typeorm';
import { AuditAction, Gender } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike } from '../../common/dto/pagination-query.dto';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { pickUserRef } from '../../common/utils/person.util';
import { dayRangeToUtc } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { ControlAlertsService } from '../control-alerts/control-alerts.service';
import { LabResultsService } from '../lab-results/lab-results.service';
import { Patient } from '../patients/entities/patient.entity';
import { QueueTicketService } from '../queues/entities/queue-ticket-service.entity';
import { QueueTicket } from '../queues/entities/queue-ticket.entity';
import { SettingsService } from '../settings/settings.service';
import { ageInMonths, flagNumber, flagText, parseNumber, pickRange, ResultFlag } from './domain/reference-range';
import { approverAllowed, canApproveReports, canEnterReport, commandAllowed, ReportCommand } from './domain/report-rules';
import { CreateLabReportDto, LabReportQueryDto, ReasonDto, SaveLabReportDto } from './dto/lab-report.dto';
import { LabReportValue } from './entities/lab-report-value.entity';
import { LabReport, LabReportStatus } from './entities/lab-report.entity';
import { LabTest } from './entities/lab-test.entity';
import { ServiceLabTest } from './entities/service-lab-test.entity';
import { LabReportPdfService } from './lab-report-pdf.service';

type UserRef = { id: string; firstName: string; lastName: string } | null;

export interface LabReportValueView {
  id: string;
  testId: string;
  testCode: string;
  testName: string;
  unit: string | null;
  resultType: string;
  options: string[];
  decimals: number;
  valueNumeric: number | null;
  valueText: string | null;
  refLow: number | null;
  refHigh: number | null;
  refText: string | null;
  flag: ResultFlag | null;
}

export interface LabReportView {
  id: string;
  status: LabReportStatus;
  title: string;
  conclusion: string | null;
  patient: { id: string; patientCode: string; firstName: string; lastName: string; middleName: string | null; birthDate: string | null; gender: Gender | null };
  queueTicket: { id: string; ticketNumber: string; queueDate: string; doctorId: string | null } | null;
  values: LabReportValueView[];
  /** Values outside their reference range. */
  abnormalCount: number;
  createdBy: UserRef;
  submittedAt: Date | null;
  submittedBy: UserRef;
  approvedAt: Date | null;
  approvedBy: UserRef;
  returnedAt: Date | null;
  returnReason: string | null;
  labResultId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DynamicsSeries {
  testId: string;
  code: string;
  name: string;
  unit: string | null;
  resultType: string;
  points: { reportId: string; date: Date; value: number | null; text: string | null; flag: ResultFlag | null; refLow: number | null; refHigh: number | null }[];
}

const REPORT_USER = (alias: string) => [`${alias}.id`, `${alias}.firstName`, `${alias}.lastName`];

/** Structured lab results: entry, the lab head's approval (two people), the generated PDF and the patient's dynamics. */
@Injectable()
export class LabReportsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly results: LabResultsService,
    private readonly pdf: LabReportPdfService,
    private readonly alerts: ControlAlertsService,
  ) {}

  private baseQuery(manager: EntityManager = this.dataSource.manager): SelectQueryBuilder<LabReport> {
    return manager
      .getRepository(LabReport)
      .createQueryBuilder('r')
      .innerJoin('r.patient', 'p')
      .addSelect(['p.id', 'p.patientCode', 'p.firstName', 'p.lastName', 'p.middleName', 'p.birthDate', 'p.gender', 'p.phone'])
      .leftJoin('r.queueTicket', 't')
      .addSelect(['t.id', 't.ticketNumber', 't.queueDate', 't.doctorId'])
      .leftJoin('r.createdBy', 'cb')
      .addSelect(REPORT_USER('cb'))
      .leftJoin('r.submittedBy', 'sb')
      .addSelect(REPORT_USER('sb'))
      .leftJoin('r.approvedBy', 'ab')
      .addSelect(REPORT_USER('ab'));
  }

  /** Lab staff see all reports; a doctor only those of their own queue. */
  private scope(qb: SelectQueryBuilder<LabReport>, user: AuthUser): SelectQueryBuilder<LabReport> {
    if (canApproveReports(user) || canEnterReport(user, null) || user.permissions.includes('LAB_RESULTS_VIEW') || user.permissions.includes('LAB_RESULTS_MANAGE')) return qb;
    if (!user.doctorId) return qb.andWhere('1 = 0');
    return qb.andWhere('t.doctorId = :scopeDoctorId', { scopeDoctorId: user.doctorId });
  }

  async findAll(query: LabReportQueryDto, user: AuthUser): Promise<Paginated<LabReportView>> {
    const tz = await this.settings.getTimezone();
    const qb = this.scope(this.baseQuery(), user);
    if (query.status?.length) qb.andWhere('r.status IN (:...statuses)', { statuses: query.status });
    if (query.patientId) qb.andWhere('r.patientId = :patientId', { patientId: query.patientId });
    const range = dayRangeToUtc(tz, query.dateFrom, query.dateTo);
    if (range.from) qb.andWhere('r.createdAt >= :from', { from: range.from });
    if (range.to) qb.andWhere('r.createdAt < :to', { to: range.to });
    if (query.search) {
      const s = `%${escapeLike(query.search)}%`;
      qb.andWhere(
        new Brackets((w) =>
          w
            .where("r.title ILIKE :s ESCAPE '\\'", { s })
            .orWhere("p.patientCode ILIKE :s ESCAPE '\\'", { s })
            .orWhere("(p.lastName || ' ' || p.firstName) ILIKE :s ESCAPE '\\'", { s }),
        ),
      );
    }
    qb.orderBy('r.updatedAt', query.sortOrder).addOrderBy('r.id', query.sortOrder).skip(query.skip).take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    const values = await this.valuesOf(rows.map((r) => r.id));
    return paginated(rows.map((r) => this.present(r, values.get(r.id) ?? [])), total, query.page, query.limit);
  }

  async findOne(id: string, user: AuthUser, manager: EntityManager = this.dataSource.manager): Promise<LabReportView> {
    const report = await this.scope(this.baseQuery(manager).where('r.id = :id', { id }), user).getOne();
    if (!report) throw new NotFoundException('Lab report not found');
    const values = await this.valuesOf([id], manager);
    return this.present(report, values.get(id) ?? []);
  }

  async create(dto: CreateLabReportDto, user: AuthUser, meta: RequestMeta): Promise<LabReportView> {
    const id = await this.dataSource.transaction(async (manager) => {
      const patient = await manager.getRepository(Patient).findOne({ where: { id: dto.patientId } });
      if (!patient) throw new BadRequestException('Bemor topilmadi');
      let ticket: QueueTicket | null = null;
      let serviceIds: string[] = [];
      let serviceNames: string[] = [];
      if (dto.queueTicketId) {
        ticket = await manager.getRepository(QueueTicket).findOne({ where: { id: dto.queueTicketId } });
        if (!ticket || ticket.patientId !== patient.id) throw new BadRequestException('Navbat chiptasi topilmadi');
        const lines = await manager.getRepository(QueueTicketService).find({ where: { ticketId: ticket.id }, order: { serviceName: 'ASC' } });
        serviceIds = lines.map((l) => l.serviceId);
        serviceNames = lines.map((l) => l.serviceName);
      }
      if (!canEnterReport(user, ticket)) throw new ForbiddenException('Natijani faqat o‘z navbatingizdagi ko‘rikka kirita olasiz');
      // the same visit's unfinished report is opened again instead of starting a second one
      if (ticket && !dto.testIds) {
        const open = await manager.getRepository(LabReport).findOne({ where: { queueTicketId: ticket.id, status: In(['DRAFT', 'SUBMITTED']) }, order: { createdAt: 'DESC' } });
        if (open) return open.id;
      }
      let testIds = dto.testIds ? [...new Set(dto.testIds)] : [];
      if (!dto.testIds && serviceIds.length) {
        const links = await manager.getRepository(ServiceLabTest).find({ where: { serviceId: In(serviceIds) }, order: { sortOrder: 'ASC' } });
        testIds = [...new Set(links.map((l) => l.testId))];
      }
      const title = (dto.title ?? serviceNames.join(', ')).trim().slice(0, 200) || 'Tahlil natijasi';
      const repo = manager.getRepository(LabReport);
      const saved = await repo.save(repo.create({ patientId: patient.id, queueTicketId: ticket?.id ?? null, title, conclusion: null, status: 'DRAFT', createdById: user.id }));
      await this.writeValues(manager, saved, patient, testIds.map((testId) => ({ testId, value: null })));
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.CREATE,
          module: AUDIT_MODULES.LAB_REPORTS,
          entity: 'LabReport',
          entityId: saved.id,
          newValue: { patientCode: patient.patientCode, title, tests: testIds.length, ticketNumber: ticket?.ticketNumber ?? null },
          description: `Lab report started: ${title} (${patient.patientCode})`,
          meta,
        },
        manager,
      );
      return saved.id;
    });
    return this.findOne(id, user);
  }

  async save(id: string, dto: SaveLabReportDto, user: AuthUser, meta: RequestMeta): Promise<LabReportView> {
    await this.dataSource.transaction(async (manager) => {
      const { report, patient } = await this.lockForEntry(manager, id, user, 'save');
      if (dto.title !== undefined) report.title = dto.title;
      if (dto.conclusion !== undefined) report.conclusion = dto.conclusion;
      await manager.getRepository(LabReport).update(id, { title: report.title, conclusion: report.conclusion });
      if (dto.values) await this.writeValues(manager, report, patient, dto.values);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.LAB_REPORTS,
          entity: 'LabReport',
          entityId: id,
          newValue: { title: report.title, values: dto.values?.filter((v) => v.value != null).length ?? null },
          description: `Lab report saved: ${report.title}`,
          meta,
        },
        manager,
      );
    });
    return this.findOne(id, user);
  }

  /** Laborant → lab head. Rows without a value are dropped; at least one value is needed. */
  async submit(id: string, user: AuthUser, meta: RequestMeta): Promise<LabReportView> {
    await this.dataSource.transaction(async (manager) => {
      const { report } = await this.lockForEntry(manager, id, user, 'submit');
      await manager.query(`DELETE FROM lab_report_values WHERE report_id = $1 AND value_numeric IS NULL AND value_text IS NULL`, [id]);
      const left = await manager.getRepository(LabReportValue).count({ where: { reportId: id } });
      if (!left) throw new BadRequestException({ message: 'Enter at least one value', code: 'REPORT_EMPTY' });
      await manager.getRepository(LabReport).update(id, { status: 'SUBMITTED', submittedAt: new Date(), submittedById: user.id });
      await this.log(manager, user, meta, id, `Lab report sent for approval: ${report.title}`, { status: 'SUBMITTED' });
    });
    return this.findOne(id, user);
  }

  async returnForCorrection(id: string, dto: ReasonDto, user: AuthUser, meta: RequestMeta): Promise<LabReportView> {
    await this.dataSource.transaction(async (manager) => {
      const report = await this.lockForApproval(manager, id, user, 'return');
      await manager.getRepository(LabReport).update(id, { status: 'DRAFT', returnedAt: new Date(), returnReason: dto.reason });
      await this.log(manager, user, meta, id, `Lab report returned: ${report.title}`, { status: 'DRAFT', reason: dto.reason });
    });
    return this.findOne(id, user);
  }

  /** The lab head approves: the PDF with its QR code is generated and released to the patient (bot). */
  async approve(id: string, user: AuthUser, meta: RequestMeta): Promise<LabReportView> {
    const resultId = await this.dataSource.transaction(async (manager) => {
      const report = await this.lockForApproval(manager, id, user, 'approve');
      if (!approverAllowed(user, report.submittedById)) {
        throw new ForbiddenException({ message: 'The person who sent the result cannot approve it', code: 'SAME_PERSON' });
      }
      const now = new Date();
      await manager.getRepository(LabReport).update(id, { status: 'APPROVED', approvedAt: now, approvedById: user.id });
      const view = await this.findOne(id, user, manager);
      const verifyCode = await this.results.freshVerifyCode(manager);
      const data = await this.pdf.render(view, { verifyCode, samples: await this.sampleBarcodes(manager, report.queueTicketId) });
      const newResultId = await this.results.createGenerated(manager, {
        patientId: report.patientId,
        queueTicketId: report.queueTicketId,
        title: report.title,
        fileName: `${report.title.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 120).trim() || 'natija'}.pdf`,
        data,
        verifyCode,
        reportId: id,
        userId: user.id,
      });
      await manager.getRepository(LabReport).update(id, { labResultId: newResultId });
      await this.log(manager, user, meta, id, `Lab report approved: ${report.title}`, { status: 'APPROVED', labResultId: newResultId });
      return newResultId;
    });
    this.results.announce(resultId);
    return this.findOne(id, user);
  }

  /** The lab head takes an approved result back: the file is withdrawn (the bot deletes the message) and it is a draft again. */
  async revoke(id: string, dto: ReasonDto, user: AuthUser, meta: RequestMeta): Promise<LabReportView> {
    const report = await this.dataSource.transaction((manager) => this.lockForApproval(manager, id, user, 'revoke'));
    if (report.labResultId) {
      await this.dataSource.query(`UPDATE lab_samples SET status = 'IN_ANALYSIS', ready_at = NULL, ready_by_id = NULL, lab_result_id = NULL, updated_at = now() WHERE lab_result_id = $1`, [report.labResultId]);
      await this.results.remove(report.labResultId, user, meta, { byReportRevoke: true });
    }
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(LabReport).update(id, {
        status: 'DRAFT',
        approvedAt: null,
        approvedById: null,
        submittedAt: null,
        submittedById: null,
        labResultId: null,
        returnedAt: new Date(),
        returnReason: dto.reason,
      });
      await this.log(manager, user, meta, id, `Approved lab report revoked: ${report.title}`, { status: 'DRAFT', reason: dto.reason });
    });
    const view = await this.findOne(id, user);
    this.alerts.notify(
      'RESULT_REVOKE',
      [
        { label: 'Bemor', value: view.patient?.patientCode },
        { label: 'Natija', value: view.title },
        { label: 'Sabab', value: dto.reason },
      ],
      user,
    );
    return view;
  }

  async remove(id: string, user: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    await this.dataSource.transaction(async (manager) => {
      const { report } = await this.lockForEntry(manager, id, user, 'delete');
      await manager.getRepository(LabReport).delete(id);
      await this.audit.log(
        { userId: user.id, action: AuditAction.DELETE, module: AUDIT_MODULES.LAB_REPORTS, entity: 'LabReport', entityId: id, oldValue: { title: report.title }, description: `Lab report draft deleted: ${report.title}`, meta },
        manager,
      );
    });
    return { ok: true };
  }

  /** Preview PDF: drafts and reports waiting for approval carry a "not approved" watermark and no QR code. */
  async previewPdf(id: string, user: AuthUser): Promise<{ name: string; mime: string; data: Buffer }> {
    const view = await this.findOne(id, user);
    if (view.status === 'APPROVED' && view.labResultId) {
      const file = await this.results.file(view.labResultId, user);
      return file;
    }
    const data = await this.pdf.render(view, { verifyCode: null, samples: await this.sampleBarcodes(this.dataSource.manager, view.queueTicket?.id ?? null) });
    return { name: `${view.title.slice(0, 80)} (tasdiqlanmagan).pdf`, mime: 'application/pdf', data };
  }

  /** Every approved value of a patient, per test, oldest first (patient card chart). */
  async dynamics(patientId: string, user: AuthUser): Promise<DynamicsSeries[]> {
    const qb = this.scope(this.baseQuery().where('r.patientId = :patientId', { patientId }).andWhere("r.status = 'APPROVED'"), user);
    const reports = await qb.getMany();
    if (!reports.length) return [];
    const rows = await this.dataSource
      .getRepository(LabReportValue)
      .createQueryBuilder('v')
      .innerJoin('v.test', 'lt')
      .addSelect(['lt.id', 'lt.sortOrder', 'lt.name'])
      .where({ reportId: In(reports.map((r) => r.id)) })
      .getMany();
    const approvedAt = new Map(reports.map((r) => [r.id, r.approvedAt ?? r.updatedAt]));
    const series = new Map<string, DynamicsSeries & { sort: number }>();
    for (const v of rows) {
      const s = series.get(v.testId) ?? { testId: v.testId, code: v.testCode, name: v.test?.name ?? v.testName, unit: v.unit, resultType: v.resultType, points: [], sort: v.test?.sortOrder ?? 0 };
      s.points.push({ reportId: v.reportId, date: approvedAt.get(v.reportId)!, value: v.valueNumeric, text: v.valueText, flag: v.flag, refLow: v.refLow, refHigh: v.refHigh });
      series.set(v.testId, s);
    }
    return [...series.values()]
      .map(({ sort: _sort, ...s }) => ({ ...s, points: s.points.sort((a, b) => a.date.getTime() - b.date.getTime()) }))
      .sort((a, b) => (series.get(a.testId)!.sort - series.get(b.testId)!.sort) || a.name.localeCompare(b.name));
  }

  // ---- helpers ----

  private async lockForEntry(manager: EntityManager, id: string, user: AuthUser, command: ReportCommand): Promise<{ report: LabReport; patient: Patient }> {
    const report = await manager.getRepository(LabReport).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!report) throw new NotFoundException('Lab report not found');
    const ticket = report.queueTicketId ? await manager.getRepository(QueueTicket).findOne({ where: { id: report.queueTicketId } }) : null;
    if (!canEnterReport(user, ticket) && !canApproveReports(user)) throw new ForbiddenException('Bu natija sizning navbatingizda emas');
    if (!commandAllowed(report.status, command)) throw new ConflictException({ message: `Not possible for a ${report.status} report`, code: 'REPORT_STATUS' });
    const patient = await manager.getRepository(Patient).findOneOrFail({ where: { id: report.patientId } });
    return { report, patient };
  }

  private async lockForApproval(manager: EntityManager, id: string, user: AuthUser, command: ReportCommand): Promise<LabReport> {
    if (!canApproveReports(user)) throw new ForbiddenException('LAB_REPORTS_APPROVE kerak');
    const report = await manager.getRepository(LabReport).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!report) throw new NotFoundException('Lab report not found');
    if (!commandAllowed(report.status, command)) throw new ConflictException({ message: `Not possible for a ${report.status} report`, code: 'REPORT_STATUS' });
    return report;
  }

  /** Rebuilds the value rows: parses what was typed, picks the patient's reference range and flags the value. */
  private async writeValues(manager: EntityManager, report: LabReport, patient: Patient, input: { testId: string; value?: string | null }[]): Promise<void> {
    const ids = [...new Set(input.map((v) => v.testId))];
    const tests = ids.length ? await manager.getRepository(LabTest).find({ where: { id: In(ids) }, relations: { ranges: true } }) : [];
    if (tests.length !== ids.length) throw new BadRequestException('Unknown lab test');
    const byId = new Map(tests.map((t) => [t.id, t]));
    const age = ageInMonths(patient.birthDate, new Date());
    const rows = ids.map((testId) => {
      const test = byId.get(testId)!;
      const raw = input.find((v) => v.testId === testId)?.value?.trim() || null;
      const range = pickRange(test.ranges ?? [], patient.gender ?? null, age);
      let valueNumeric: number | null = null;
      let valueText: string | null = null;
      let flag: ResultFlag | null = null;
      if (raw != null) {
        if (test.resultType === 'NUMBER') {
          valueNumeric = parseNumber(raw);
          if (valueNumeric == null) throw new BadRequestException({ message: `«${test.name}»: enter a number`, code: 'REPORT_VALUE', testId });
          flag = flagNumber(valueNumeric, range);
        } else {
          if (test.resultType === 'OPTION' && !test.options.some((o) => o.toLowerCase() === raw.toLowerCase())) {
            throw new BadRequestException({ message: `«${test.name}»: choose one of the answers`, code: 'REPORT_VALUE', testId });
          }
          valueText = test.resultType === 'OPTION' ? test.options.find((o) => o.toLowerCase() === raw.toLowerCase())! : raw;
          flag = flagText(valueText, range);
        }
      }
      return {
        reportId: report.id,
        testId,
        testCode: test.code,
        testName: test.name,
        unit: test.unit,
        resultType: test.resultType,
        valueNumeric,
        valueText,
        refLow: test.resultType === 'NUMBER' ? (range?.low ?? null) : null,
        refHigh: test.resultType === 'NUMBER' ? (range?.high ?? null) : null,
        refText: test.resultType === 'NUMBER' ? null : (range?.normalText ?? null),
        flag,
        sortOrder: test.sortOrder,
      };
    });
    await manager.getRepository(LabReportValue).delete({ reportId: report.id });
    if (rows.length) await manager.getRepository(LabReportValue).insert(rows);
  }

  private async valuesOf(reportIds: string[], manager: EntityManager = this.dataSource.manager): Promise<Map<string, LabReportValueView[]>> {
    const map = new Map<string, LabReportValueView[]>();
    if (!reportIds.length) return map;
    const rows = await manager
      .getRepository(LabReportValue)
      .createQueryBuilder('v')
      .innerJoin('v.test', 'lt')
      .addSelect(['lt.id', 'lt.options', 'lt.decimals'])
      .where({ reportId: In(reportIds) })
      .orderBy('v.sortOrder', 'ASC')
      .addOrderBy('v.testName', 'ASC')
      .getMany();
    for (const v of rows) {
      map.set(v.reportId, [
        ...(map.get(v.reportId) ?? []),
        {
          id: v.id,
          testId: v.testId,
          testCode: v.testCode,
          testName: v.testName,
          unit: v.unit,
          resultType: v.resultType,
          options: v.test?.options ?? [],
          decimals: v.test?.decimals ?? 1,
          valueNumeric: v.valueNumeric,
          valueText: v.valueText,
          refLow: v.refLow,
          refHigh: v.refHigh,
          refText: v.refText,
          flag: v.flag,
        },
      ]);
    }
    return map;
  }

  private async sampleBarcodes(manager: EntityManager, ticketId: string | null): Promise<string[]> {
    if (!ticketId) return [];
    const rows: { barcode: string }[] = await manager.query(`SELECT barcode FROM lab_samples WHERE queue_ticket_id = $1 AND status <> 'REJECTED' ORDER BY barcode`, [ticketId]);
    return rows.map((r) => r.barcode);
  }

  private present(r: LabReport, values: LabReportValueView[]): LabReportView {
    return {
      id: r.id,
      status: r.status,
      title: r.title,
      conclusion: r.conclusion,
      patient: {
        id: r.patient!.id,
        patientCode: r.patient!.patientCode,
        firstName: r.patient!.firstName,
        lastName: r.patient!.lastName,
        middleName: r.patient!.middleName,
        birthDate: r.patient!.birthDate,
        gender: r.patient!.gender,
      },
      queueTicket: r.queueTicket ? { id: r.queueTicket.id, ticketNumber: r.queueTicket.ticketNumber, queueDate: r.queueTicket.queueDate, doctorId: r.queueTicket.doctorId } : null,
      values,
      abnormalCount: values.filter((v) => v.flag && v.flag !== 'N').length,
      createdBy: pickUserRef(r.createdBy),
      submittedAt: r.submittedAt,
      submittedBy: pickUserRef(r.submittedBy),
      approvedAt: r.approvedAt,
      approvedBy: pickUserRef(r.approvedBy),
      returnedAt: r.returnedAt,
      returnReason: r.returnReason,
      labResultId: r.labResultId,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }

  private log(manager: EntityManager, user: AuthUser, meta: RequestMeta, id: string, description: string, newValue: Record<string, unknown>): Promise<void> {
    return this.audit.log({ userId: user.id, action: AuditAction.UPDATE, module: AUDIT_MODULES.LAB_REPORTS, entity: 'LabReport', entityId: id, newValue, description, meta }, manager);
  }
}
