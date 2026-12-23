import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Brackets, DataSource, EntityManager, SelectQueryBuilder } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike, PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { pickUserRef } from '../../common/utils/person.util';
import { dateInTz, dayRangeToUtc } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { ControlAlertsService } from '../control-alerts/control-alerts.service';
import { ReasonDto } from '../lab-reports/dto/lab-report.dto';
import { approverAllowed, commandAllowed, ReportCommand } from '../lab-reports/domain/report-rules';
import type { LabReportStatus } from '../lab-reports/entities/lab-report.entity';
import { newVerifyCode, normalizeVerifyCode } from '../lab-results/result-stamp.service';
import { LabFindingsService } from '../lab-registers/lab-findings.service';
import { LabSample } from '../lab-samples/entities/lab-sample.entity';
import { formatActNumber, ObjectKind } from '../sampling-acts/domain/act-rules';
import { LabSampleObject } from '../sampling-acts/entities/lab-sample-object.entity';
import type { ExternalSource } from '../lab-referrals/domain/referral';
import { externalOfProtocol } from '../lab-referrals/referral-sources';
import { SettingsService } from '../settings/settings.service';
import { formatMeasured, numberConforms, parseMeasured, textConforms } from './domain/conformity';
import { CreateTestProtocolDto, SaveProtocolServicesDto, SaveTestProtocolDto, TestProtocolQueryDto } from './dto/test-protocol.dto';
import { RequirementSet } from './entities/requirement-set.entity';
import { TestProtocol, TestProtocolValue } from './entities/test-protocol.entity';
import { ProtocolServicesService, ProtocolServiceView } from './protocol-services.service';
import { TestProtocolPdfService } from './test-protocol-pdf.service';

type UserRef = { id: string; firstName: string; lastName: string } | null;
export type ProtocolValueView = Pick<TestProtocolValue, 'testId' | 'testName' | 'unit' | 'resultType' | 'options' | 'low' | 'high' | 'text' | 'value' | 'conforms'>;

export interface ProtocolSample {
  id: string;
  barcode: string;
  receivedAt: Date;
  object: Omit<LabSampleObject, 'sample' | 'sampleId'>;
  act: { id: string; actNumber: string; organization: string; objectName: string; address: string | null; sampledAt: Date };
}

export interface TestProtocolListItem {
  id: string;
  protocolNumber: string | null;
  status: LabReportStatus;
  sample: { barcode: string; kind: ObjectKind; name: string; organization: string; actNumber: string };
  /** Indicators that do not meet their requirement. */
  failed: number;
  updatedAt: Date;
}

export interface TestProtocolView {
  id: string;
  protocolNumber: string | null;
  revision: number;
  status: LabReportStatus;
  sample: ProtocolSample;
  objectDocument: string | null;
  methodDocument: string | null;
  marking: string | null;
  conditions: string | null;
  testedFrom: string | null;
  testedTo: string | null;
  note: string | null;
  values: ProtocolValueView[];
  services: ProtocolServiceView[];
  /** Tests sent to another laboratory; without `receivedAt` the answer has not come. */
  external: ExternalSource[];
  createdBy: UserRef;
  submittedAt: Date | null;
  submittedBy: UserRef;
  approvedAt: Date | null;
  approvedBy: UserRef;
  returnReason: string | null;
}

export interface WaitingSample {
  id: string;
  barcode: string;
  kind: ObjectKind;
  name: string;
  organization: string;
  actNumber: string;
  receivedAt: Date;
}

export interface ProtocolVerification {
  protocolNumber: string;
  issuedAt: string;
  organization: string;
  sampleName: string;
  approvedBy: string | null;
  clinic: { name: string; logo: string | null; stamp: string | null };
}

const USER_REF = (alias: string) => [`${alias}.id`, `${alias}.firstName`, `${alias}.lastName`];

/** Test protocols of site samples: entry against the laboratory's requirements, two-person approval, number, QR code and PDF. */
@Injectable()
export class TestProtocolsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly alerts: ControlAlertsService,
    private readonly pdf: TestProtocolPdfService,
    private readonly services: ProtocolServicesService,
    private readonly findings: LabFindingsService,
  ) {}

  private baseQuery(manager: EntityManager = this.dataSource.manager): SelectQueryBuilder<TestProtocol> {
    return manager
      .getRepository(TestProtocol)
      .createQueryBuilder('p')
      .innerJoinAndSelect('p.sample', 's')
      .innerJoinAndSelect('s.object', 'o')
      .innerJoinAndSelect('s.samplingAct', 'a')
      .leftJoin('p.createdBy', 'cb')
      .addSelect(USER_REF('cb'))
      .leftJoin('p.submittedBy', 'sb')
      .addSelect(USER_REF('sb'))
      .leftJoin('p.approvedBy', 'ab')
      .addSelect(USER_REF('ab'));
  }

  async findAll(query: TestProtocolQueryDto): Promise<Paginated<TestProtocolListItem>> {
    const tz = await this.settings.getTimezone();
    const qb = this.baseQuery();
    if (query.status?.length) qb.andWhere('p.status IN (:...statuses)', { statuses: query.status });
    const range = dayRangeToUtc(tz, query.dateFrom, query.dateTo);
    if (range.from) qb.andWhere('p.createdAt >= :from', { from: range.from });
    if (range.to) qb.andWhere('p.createdAt < :to', { to: range.to });
    if (query.search) {
      const columns = ['p.protocolNumber', 's.barcode', 'o.name', 'a.actNumber', 'a.organization'];
      qb.andWhere(new Brackets((w) => columns.forEach((c) => w.orWhere(`${c} ILIKE :s ESCAPE '\\'`, { s: `%${escapeLike(query.search!)}%` }))));
    }
    const [rows, total] = await qb.orderBy('p.updatedAt', query.sortOrder).addOrderBy('p.id', query.sortOrder).skip(query.skip).take(query.limit).getManyAndCount();
    const failed: { id: string; n: number }[] = rows.length
      ? await this.dataSource.query(`SELECT protocol_id AS id, count(*)::int AS n FROM test_protocol_values WHERE conforms = false AND protocol_id = ANY($1::uuid[]) GROUP BY 1`, [rows.map((r) => r.id)])
      : [];
    const failedOf = new Map(failed.map((f) => [f.id, f.n]));
    return paginated(
      rows.map(({ id, protocolNumber, status, sample, updatedAt }) => ({
        id,
        protocolNumber,
        status,
        sample: {
          barcode: sample!.barcode,
          kind: sample!.object!.kind,
          name: sample!.object!.name,
          organization: sample!.samplingAct!.organization,
          actNumber: sample!.samplingAct!.actNumber,
        },
        failed: failedOf.get(id) ?? 0,
        updatedAt,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  /** Accepted site samples without a protocol, oldest first. */
  async waiting(query: PaginationQueryDto): Promise<Paginated<WaitingSample>> {
    const qb = this.dataSource
      .getRepository(LabSample)
      .createQueryBuilder('s')
      .innerJoinAndSelect('s.object', 'o')
      .innerJoinAndSelect('s.samplingAct', 'a')
      .where("s.status <> 'REJECTED'")
      .andWhere('NOT EXISTS (SELECT 1 FROM test_protocols tp WHERE tp.sample_id = s.id)');
    if (query.search) {
      const columns = ['s.barcode', 'o.name', 'a.actNumber', 'a.organization'];
      qb.andWhere(new Brackets((w) => columns.forEach((c) => w.orWhere(`${c} ILIKE :s ESCAPE '\\'`, { s: `%${escapeLike(query.search!)}%` }))));
    }
    const [rows, total] = await qb.orderBy('s.receivedAt', 'ASC').addOrderBy('s.barcode', 'ASC').skip(query.skip).take(query.limit).getManyAndCount();
    return paginated(
      rows.map((s) => ({
        id: s.id,
        barcode: s.barcode,
        kind: s.object!.kind,
        name: s.object!.name,
        organization: s.samplingAct!.organization,
        actNumber: s.samplingAct!.actNumber,
        receivedAt: s.receivedAt,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async findOne(id: string, manager: EntityManager = this.dataSource.manager): Promise<TestProtocolView> {
    const p = await this.baseQuery(manager).leftJoinAndSelect('p.values', 'v').where('p.id = :id', { id }).orderBy('v.position', 'ASC').getOne();
    if (!p) throw new NotFoundException('Test protocol not found');
    const act = p.sample!.samplingAct!;
    const { sampleId: _sampleId, sample: _sample, ...object } = p.sample!.object!;
    return {
      id: p.id,
      protocolNumber: p.protocolNumber,
      revision: p.revision,
      status: p.status,
      sample: {
        id: p.sampleId,
        barcode: p.sample!.barcode,
        receivedAt: p.sample!.receivedAt,
        object,
        act: { id: act.id, actNumber: act.actNumber, organization: act.organization, objectName: act.objectName, address: act.address, sampledAt: act.sampledAt },
      },
      objectDocument: p.objectDocument,
      methodDocument: p.methodDocument,
      marking: p.marking,
      conditions: p.conditions,
      testedFrom: p.testedFrom,
      testedTo: p.testedTo,
      note: p.note,
      values: (p.values ?? []).map(({ testId, testName, unit, resultType, options, low, high, text, value, conforms }) => ({ testId, testName, unit, resultType, options, low, high, text, value, conforms })),
      services: await this.services.list(id, manager),
      external: await externalOfProtocol(manager, id),
      createdBy: pickUserRef(p.createdBy),
      submittedAt: p.submittedAt,
      submittedBy: pickUserRef(p.submittedBy),
      approvedAt: p.approvedAt,
      approvedBy: pickUserRef(p.approvedBy),
      returnReason: p.returnReason,
    };
  }

  /** Copies the indicators and limits of a requirement set, so a later edit of the set does not change the protocol. */
  async create(dto: CreateTestProtocolDto, user: AuthUser, meta: RequestMeta): Promise<TestProtocolView> {
    const today = dateInTz(await this.settings.getTimezone());
    const id = await this.dataSource.transaction(async (manager) => {
      const sample = await manager.getRepository(LabSample).findOne({ where: { id: dto.sampleId }, lock: { mode: 'pessimistic_write' } });
      if (!sample?.samplingActId) throw new BadRequestException('Tashkilotdan olingan namuna topilmadi');
      if (sample.status === 'REJECTED') throw new ConflictException({ message: 'A rejected sample has no protocol', code: 'SAMPLE_STATUS' });
      const repo = manager.getRepository(TestProtocol);
      if (await repo.exists({ where: { sampleId: sample.id } })) throw new ConflictException({ message: 'The sample already has a protocol', code: 'PROTOCOL_EXISTS' });
      const object = await manager.getRepository(LabSampleObject).findOneOrFail({ where: { sampleId: sample.id } });
      const set = await manager.getRepository(RequirementSet).findOne({ where: { id: dto.requirementSetId, isActive: true }, relations: { items: { test: true } } });
      if (!set) throw new BadRequestException('Talablar ro‘yxati topilmadi');
      if (set.kind !== object.kind) throw new BadRequestException('Talablar ro‘yxati boshqa turdagi namuna uchun');

      const saved = await repo.save(
        repo.create({
          sampleId: sample.id,
          status: 'DRAFT',
          objectDocument: set.objectDocument ?? object.normativeDocument,
          methodDocument: set.methodDocument,
          testedFrom: today,
          createdById: user.id,
        }),
      );
      await manager.getRepository(TestProtocolValue).insert(
        set.items!.map(({ testId, position, low, high, text, test }) => ({
          protocolId: saved.id,
          testId,
          position,
          testName: test!.name,
          unit: test!.unit,
          resultType: test!.resultType,
          options: test!.options,
          low,
          high,
          text,
          value: null,
          conforms: null,
        })),
      );
      await this.services.copyFromSet(manager, set.id, saved.id, today);
      if (sample.status === 'RECEIVED') {
        await manager.getRepository(LabSample).update(sample.id, { status: 'IN_ANALYSIS', analysisStartedAt: new Date(), analysisStartedById: user.id });
      }
      await this.log(manager, user, meta, AuditAction.CREATE, saved.id, `Test protocol started: ${sample.barcode}`, { barcode: sample.barcode, requirements: set.name });
      return saved.id;
    });
    return this.findOne(id);
  }

  async save(id: string, dto: SaveTestProtocolDto, user: AuthUser, meta: RequestMeta): Promise<TestProtocolView> {
    await this.dataSource.transaction(async (manager) => {
      const protocol = await this.lock(manager, id, 'save');
      const { values, ...header } = dto;
      const from = header.testedFrom === undefined ? protocol.testedFrom : header.testedFrom;
      const to = header.testedTo === undefined ? protocol.testedTo : header.testedTo;
      if (from && to && from > to) throw new BadRequestException('Sinov tugagan sana boshlangan sanadan oldin bo‘lishi mumkin emas');
      await manager.getRepository(TestProtocol).update(id, { ...header, updatedAt: new Date() });
      if (values?.length) await this.writeValues(manager, id, values);
      await this.log(manager, user, meta, AuditAction.UPDATE, id, 'Test protocol saved', { ...header, values: values?.map((v) => ({ testId: v.testId, value: v.value ?? null })) });
    });
    return this.findOne(id);
  }

  /** The lab services done for the sample (DRAFT only): what the reagent norms count. */
  async saveServices(id: string, dto: SaveProtocolServicesDto, user: AuthUser, meta: RequestMeta): Promise<TestProtocolView> {
    const reason = dto.reason ?? null;
    const changes = await this.dataSource.transaction(async (manager) => {
      await this.lock(manager, id, 'save');
      const changed = await this.services.replace(manager, id, dto);
      if (changed.length) await this.log(manager, user, meta, AuditAction.UPDATE, id, 'Analyses of the site sample changed', { services: changed, reason });
      return changed;
    });
    const view = await this.findOne(id);
    await this.services.settle(changes, view.sample.barcode, reason, user);
    return view;
  }

  /** Every indicator needs a value: an unmeasured one must not silently disappear from an official document. */
  async submit(id: string, user: AuthUser, meta: RequestMeta): Promise<TestProtocolView> {
    await this.dataSource.transaction(async (manager) => {
      const protocol = await this.lock(manager, id, 'submit');
      const empty = await manager.getRepository(TestProtocolValue).createQueryBuilder('v').where('v.protocolId = :id AND v.value IS NULL', { id }).orderBy('v.position').getMany();
      if (empty.length) throw new BadRequestException({ message: `Natija kiritilmagan: ${empty.map((v) => v.testName).join(', ')}`, code: 'PROTOCOL_INCOMPLETE' });
      if (!protocol.testedFrom || !protocol.testedTo) throw new BadRequestException({ message: 'Sinov boshlangan va tugagan sanani kiriting', code: 'PROTOCOL_INCOMPLETE' });
      await manager.getRepository(TestProtocol).update(id, { status: 'SUBMITTED', submittedAt: new Date(), submittedById: user.id, returnReason: null });
      await this.log(manager, user, meta, AuditAction.UPDATE, id, 'Test protocol sent for approval', { status: 'SUBMITTED' });
    });
    return this.findOne(id);
  }

  async returnForCorrection(id: string, dto: ReasonDto, user: AuthUser, meta: RequestMeta): Promise<TestProtocolView> {
    await this.dataSource.transaction(async (manager) => {
      await this.lock(manager, id, 'return');
      await manager.getRepository(TestProtocol).update(id, { status: 'DRAFT', returnReason: dto.reason });
      await this.log(manager, user, meta, AuditAction.UPDATE, id, 'Test protocol returned', { status: 'DRAFT', reason: dto.reason });
    });
    return this.findOne(id);
  }

  /** The number, the QR code and the PDF are made together; the sample becomes ready. */
  async approve(id: string, user: AuthUser, meta: RequestMeta): Promise<TestProtocolView> {
    const year = Number(dateInTz(await this.settings.getTimezone()).slice(0, 4));
    await this.dataSource.transaction(async (manager) => {
      const protocol = await this.lock(manager, id, 'approve');
      if (!approverAllowed(user, protocol.submittedById)) {
        throw new ForbiddenException({ message: 'The person who sent the protocol cannot approve it', code: 'SAME_PERSON' });
      }
      const now = new Date();
      const approval = {
        status: 'APPROVED' as const,
        protocolNumber: protocol.protocolNumber ?? (await this.nextNumber(manager, year)),
        revision: protocol.revision + 1,
        approvedAt: now,
        approvedById: user.id,
        verifyCode: newVerifyCode(),
      };
      const view: TestProtocolView = { ...(await this.findOne(id, manager)), ...approval, approvedBy: { id: user.id, firstName: user.firstName, lastName: user.lastName } };
      await manager.getRepository(TestProtocol).update(id, { ...approval, pdf: await this.pdf.render(view, approval.verifyCode) });
      await manager.query(
        `UPDATE lab_samples SET status = 'READY', ready_at = $2, ready_by_id = $3, updated_at = now() WHERE id = $1 AND status <> 'READY'`,
        [protocol.sampleId, now, protocol.submittedById],
      );
      await this.findings.recordProtocol(manager, { id, sampleId: protocol.sampleId, protocolNumber: approval.protocolNumber }, now);
      await this.log(manager, user, meta, AuditAction.UPDATE, id, `Test protocol approved: ${approval.protocolNumber}`, { status: 'APPROVED', protocolNumber: approval.protocolNumber, revision: approval.revision });
    });
    return this.findOne(id);
  }

  /** Takes an approved protocol back: the QR code of the printed copies stops being valid, the number stays. */
  async revoke(id: string, dto: ReasonDto, user: AuthUser, meta: RequestMeta): Promise<TestProtocolView> {
    await this.dataSource.transaction(async (manager) => {
      const protocol = await this.lock(manager, id, 'revoke');
      await manager
        .getRepository(TestProtocol)
        .update(id, { status: 'DRAFT', verifyCode: null, pdf: null, approvedAt: null, approvedById: null, submittedAt: null, submittedById: null, returnReason: dto.reason });
      await manager.getRepository(LabSample).update(protocol.sampleId, { status: 'IN_ANALYSIS', readyAt: null, readyById: null });
      await this.findings.withdraw(manager, { testProtocolId: id }, dto.reason);
      await this.log(manager, user, meta, AuditAction.UPDATE, id, `Approved test protocol revoked: ${protocol.protocolNumber}`, { status: 'DRAFT', reason: dto.reason, revision: protocol.revision });
    });
    const view = await this.findOne(id);
    this.alerts.notify(
      'RESULT_REVOKE',
      [
        { label: 'Bayonnoma', value: view.protocolNumber },
        { label: 'Tashkilot', value: view.sample.act.organization },
        { label: 'Sabab', value: dto.reason },
      ],
      user,
    );
    return view;
  }

  /** Only a draft that never got a number: numbered protocols leave no gap. Its analyses are no longer counted. */
  async remove(id: string, user: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    const { barcode } = (await this.findOne(id)).sample;
    const reason = 'Bayonnoma qoralamasi o‘chirildi';
    const changes = await this.dataSource.transaction(async (manager) => {
      const protocol = await this.lock(manager, id, 'delete');
      if (protocol.protocolNumber) throw new ConflictException({ message: 'A numbered protocol cannot be deleted', code: 'PROTOCOL_NUMBERED' });
      const changed = await this.services.replace(manager, id, { services: [], reason }, true);
      await manager.getRepository(TestProtocol).delete(id);
      await this.log(manager, user, meta, AuditAction.DELETE, id, 'Test protocol draft deleted', { sampleId: protocol.sampleId, services: changed });
      return changed;
    });
    await this.services.settle(changes, barcode, reason, user);
    return { ok: true };
  }

  /** The stored document of an approved protocol; otherwise a preview with a "not approved" watermark. */
  async file(id: string): Promise<{ name: string; mime: string; data: Buffer }> {
    const stored = await this.dataSource.getRepository(TestProtocol).createQueryBuilder('p').select(['p.id', 'p.status', 'p.protocolNumber']).addSelect('p.pdf').where('p.id = :id', { id }).getOne();
    if (!stored) throw new NotFoundException('Test protocol not found');
    if (stored.status === 'APPROVED') return { name: `bayonnoma-${stored.protocolNumber!.replace('/', '-')}.pdf`, mime: 'application/pdf', data: stored.pdf! };
    return { name: 'bayonnoma (tasdiqlanmagan).pdf', mime: 'application/pdf', data: await this.pdf.render(await this.findOne(id), null) };
  }

  /** Public QR check. No values: the paper is compared with the number, organization and sample. */
  async verify(rawCode: string): Promise<ProtocolVerification> {
    const code = normalizeVerifyCode(rawCode);
    const p = code ? await this.baseQuery().where("p.verifyCode = :code AND p.status = 'APPROVED'", { code }).getOne() : null;
    if (!p) throw new NotFoundException('Test protocol not found');
    const s = await this.settings.getAll();
    return {
      protocolNumber: p.protocolNumber!,
      issuedAt: p.approvedAt!.toISOString(),
      organization: p.sample!.samplingAct!.organization,
      sampleName: p.sample!.object!.name,
      approvedBy: p.approvedBy ? `${p.approvedBy.lastName} ${p.approvedBy.firstName}`.trim() : null,
      clinic: { name: s.hospitalName, logo: s.logo, stamp: s.stamp },
    };
  }

  private async lock(manager: EntityManager, id: string, command: ReportCommand): Promise<TestProtocol> {
    const protocol = await manager.getRepository(TestProtocol).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!protocol) throw new NotFoundException('Test protocol not found');
    if (!commandAllowed(protocol.status, command)) throw new ConflictException({ message: `Not possible for a ${protocol.status} protocol`, code: 'REPORT_STATUS' });
    return protocol;
  }

  private async writeValues(manager: EntityManager, protocolId: string, input: { testId: string; value?: string | null }[]): Promise<void> {
    const repo = manager.getRepository(TestProtocolValue);
    const rows = new Map((await repo.find({ where: { protocolId } })).map((r) => [r.testId, r]));
    for (const { testId, value: raw } of input) {
      const row = rows.get(testId);
      if (!row) throw new BadRequestException('Unknown indicator');
      await repo.update({ protocolId, testId }, raw ? this.judge(row, raw) : { value: null, conforms: null });
    }
  }

  private judge(row: TestProtocolValue, raw: string): { value: string; conforms: boolean | null } {
    if (row.resultType === 'NUMBER') {
      const measured = parseMeasured(raw);
      if (!measured) throw new BadRequestException({ message: `«${row.testName}»: son kiriting (masalan 12,5 yoki <0,01)`, code: 'REPORT_VALUE' });
      return { value: formatMeasured(measured), conforms: numberConforms(measured, row) };
    }
    const value = row.resultType === 'OPTION' ? row.options.find((o) => o.toLowerCase() === raw.toLowerCase()) : raw;
    if (!value) throw new BadRequestException({ message: `«${row.testName}»: javoblardan birini tanlang`, code: 'REPORT_VALUE' });
    return { value, conforms: textConforms(value, row) };
  }

  /** The counter row stays locked until the approval commits, so numbers have no gaps or repeats. */
  private async nextNumber(manager: EntityManager, year: number): Promise<string> {
    const rows: { last_number: number }[] = await manager.query(
      `INSERT INTO test_protocol_counters (year, last_number) VALUES ($1, 1)
       ON CONFLICT (year) DO UPDATE SET last_number = test_protocol_counters.last_number + 1
       RETURNING last_number`,
      [year],
    );
    return formatActNumber(year, Number(rows[0].last_number));
  }

  private log(manager: EntityManager, user: AuthUser, meta: RequestMeta, action: AuditAction, id: string, description: string, value: Record<string, unknown>): Promise<void> {
    return this.audit.log({ userId: user.id, action, module: AUDIT_MODULES.LAB_REPORTS, entity: 'TestProtocol', entityId: id, newValue: value, description, meta }, manager);
  }
}
