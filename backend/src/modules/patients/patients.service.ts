import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, EntityManager, Repository } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { hasAnyPermission } from '../../common/permissions/effective-permissions';
import { PaymentScope, paymentScopeOf } from '../../common/permissions/payment-scope';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike, resolveSort } from '../../common/dto/pagination-query.dto';
import { IMAGE_STORAGE, ImageStorage } from '../../common/storage/image-storage';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { dayRangeToUtc } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService, diffObjects } from '../audit/audit.service';
import { OrganizationContractsService, OrgContractRef } from '../organization-contracts/organization-contracts.service';
import { scopePaymentView } from '../payments/domain/payment-scope-view';
import { Payment } from '../payments/entities/payment.entity';
import { QueueTicket } from '../queues/entities/queue-ticket.entity';
import { SettingsService } from '../settings/settings.service';
import { Visit } from '../visits/entities/visit.entity';
import { CreatePatientDto, DuplicateCheckQueryDto, PatientQueryDto, UpdatePatientDto } from './dto/patient.dto';
import { GeoService } from '../geo/geo.service';
import { Patient } from './entities/patient.entity';

const SORTS = { createdAt: 'p.createdAt', lastName: 'p.lastName', firstName: 'p.firstName', birthDate: 'p.birthDate', patientCode: 'p.patientCode' };
const FIELDS = ['firstName', 'lastName', 'middleName', 'birthDate', 'gender', 'phone', 'email', 'regionId', 'districtId', 'address', 'passport', 'profession', 'avatar'];
/** Phone numbers are compared by their last N digits (ignores +998 / spaces / dashes). */
const PHONE_MATCH_DIGITS = 9;
const DUPLICATE_LIMIT = 10;

export const phoneDigits = (phone: string): string => phone.replace(/\D/g, '').slice(-PHONE_MATCH_DIGITS);

export type PatientWithContracts = Patient & { orgContracts: OrgContractRef[] };

export interface PatientHistory {
  payments: Payment[];
  tickets: QueueTicket[];
  /** Dates only: the texts are read through the medical record, where access is checked and audited. */
  visits: Omit<Visit, 'complaint' | 'diagnosis' | 'notes'>[];
}

@Injectable()
export class PatientsService {
  constructor(
    @InjectRepository(Patient) private readonly repo: Repository<Patient>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    @Inject(IMAGE_STORAGE) private readonly images: ImageStorage,
    private readonly orgContracts: OrganizationContractsService,
    private readonly geo: GeoService,
  ) {}

  async findAll(query: PatientQueryDto): Promise<Paginated<PatientWithContracts>> {
    const tz = await this.settings.getTimezone();
    const qb = this.repo.createQueryBuilder('p');
    if (query.search) {
      const s = `%${escapeLike(query.search.toLowerCase())}%`;
      const digits = query.search.replace(/\D/g, '');
      qb.andWhere(
        new Brackets((w) => {
          w.where("lower(p.firstName) LIKE :s ESCAPE '\\'", { s })
            .orWhere("lower(p.lastName) LIKE :s ESCAPE '\\'", { s })
            .orWhere("lower(p.middleName) LIKE :s ESCAPE '\\'", { s })
            .orWhere("lower(p.lastName || ' ' || p.firstName) LIKE :s ESCAPE '\\'", { s })
            .orWhere("lower(p.patientCode) LIKE :s ESCAPE '\\'", { s })
            .orWhere("lower(p.passport) LIKE :s ESCAPE '\\'", { s });
          if (digits.length >= 3) w.orWhere("regexp_replace(p.phone, '\\D', '', 'g') LIKE :d", { d: `%${digits}%` });
          // organization contract number / organization name of the patient's memberships (spec §6.5)
          w.orWhere(
            "EXISTS (SELECT 1 FROM contract_clients cc INNER JOIN contracts oc ON oc.id = cc.contract_id WHERE cc.patient_id = p.id AND (lower(oc.contract_number) LIKE :s ESCAPE '\\' OR lower(oc.organization) LIKE :s ESCAPE '\\'))",
            { s },
          );
        }),
      );
    }
    if (query.gender) qb.andWhere('p.gender = :g', { g: query.gender });
    if (query.ageFrom !== undefined) {
      qb.andWhere(`p.birthDate <= (now() AT TIME ZONE :tz)::date - make_interval(years => :ageFrom)`, { tz, ageFrom: query.ageFrom });
    }
    if (query.ageTo !== undefined) {
      qb.andWhere(`p.birthDate > (now() AT TIME ZONE :tz)::date - make_interval(years => :ageToPlus)`, { tz, ageToPlus: query.ageTo + 1 });
    }
    const range = dayRangeToUtc(tz, query.dateFrom, query.dateTo);
    if (range.from) qb.andWhere('p.createdAt >= :from', { from: range.from });
    if (range.to) qb.andWhere('p.createdAt < :to', { to: range.to });
    qb.orderBy(resolveSort(query.sortBy, SORTS), query.sortOrder).addOrderBy('p.id').skip(query.skip).take(query.limit);
    const [items, total] = await qb.getManyAndCount();
    return paginated(await this.withOrgContracts(items), total, query.page, query.limit);
  }

  /** Adds the usable organization-contract memberships (patient badge, spec §6.5) — one extra query. */
  async withOrgContracts(patients: Patient[]): Promise<PatientWithContracts[]> {
    const memberships = await this.orgContracts.membershipsOf(patients.map((p) => p.id));
    return patients.map((p) => Object.assign(p, { orgContracts: memberships.get(p.id) ?? [] }));
  }

  async findOne(id: string, manager?: EntityManager): Promise<Patient> {
    const repo = manager ? manager.getRepository(Patient) : this.repo;
    const patient = await repo
      .createQueryBuilder('p')
      .leftJoin('p.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .where('p.id = :id', { id })
      .getOne();
    if (!patient) throw new NotFoundException('Patient not found');
    return patient;
  }

  /** Without PATIENTS_VIEW a doctor may only open patients that are (or were) in their own queue (spec D17). */
  async assertDoctorAccess(user: AuthUser, patientId: string): Promise<void> {
    if (hasAnyPermission(user, ['PATIENTS_VIEW'])) return;
    const hasTicket = await this.dataSource
      .getRepository(QueueTicket)
      .exists({ where: { patientId, doctorId: user.doctorId ?? undefined } });
    if (!user.doctorId || !hasTicket) throw new ForbiddenException('This patient is not in your queue');
  }

  /** Payments only for PAYMENTS_VIEW holders, limited to their payment departments like `GET /payments`. */
  async history(id: string, viewer: AuthUser): Promise<PatientHistory> {
    await this.findOne(id);
    const [payments, tickets, visits] = await Promise.all([
      hasAnyPermission(viewer, ['PAYMENTS_VIEW']) ? this.paymentsOf(id, paymentScopeOf(viewer)) : [],
      this.dataSource
        .getRepository(QueueTicket)
        .createQueryBuilder('t')
        .leftJoinAndSelect('t.department', 'dep')
        .leftJoinAndSelect('t.doctor', 'doc')
        .leftJoin('doc.user', 'du')
        .addSelect(['du.id', 'du.firstName', 'du.lastName', 'du.middleName'])
        .leftJoinAndSelect('t.ticketServices', 'ts')
        .where('t.patientId = :id', { id })
        .orderBy('t.createdAt', 'DESC')
        .take(100)
        .getMany(),
      this.dataSource.getRepository(Visit).find({
        where: { patientId: id },
        select: { id: true, queueTicketId: true, patientId: true, doctorId: true, status: true, startedAt: true, endedAt: true, createdAt: true },
        order: { startedAt: 'DESC' },
        take: 100,
      }),
    ]);
    for (const t of tickets) {
      t.services = (t.ticketServices ?? []).map((ts) => ({ id: ts.serviceId, name: ts.serviceName }));
      delete t.ticketServices;
    }
    return { payments, tickets, visits };
  }

  private async paymentsOf(patientId: string, scope: PaymentScope): Promise<Payment[]> {
    const qb = this.dataSource
      .getRepository(Payment)
      .createQueryBuilder('pay')
      .leftJoinAndSelect('pay.items', 'i')
      .leftJoinAndSelect('pay.contract', 'c')
      .where('pay.patientId = :patientId', { patientId });
    if (scope) {
      qb.andWhere('EXISTS (SELECT 1 FROM payment_items sci WHERE sci.payment_id = pay.id AND sci.department_id = ANY(:scopeDeps))', { scopeDeps: scope });
    }
    const payments = await qb.orderBy('pay.createdAt', 'DESC').take(100).getMany();
    return payments.map((p) => scopePaymentView(p, scope));
  }

  async findDuplicates(query: DuplicateCheckQueryDto, manager?: EntityManager): Promise<Patient[]> {
    const repo = manager ? manager.getRepository(Patient) : this.repo;
    const qb = repo.createQueryBuilder('p');
    let hasCriteria = false;
    qb.where(
      new Brackets((w) => {
        if (query.phone && phoneDigits(query.phone).length >= 7) {
          hasCriteria = true;
          w.orWhere(`right(regexp_replace(p.phone, '\\D', '', 'g'), ${PHONE_MATCH_DIGITS}) = :digits`, { digits: phoneDigits(query.phone) });
        }
        if (query.passport) {
          hasCriteria = true;
          w.orWhere('lower(p.passport) = :passport', { passport: query.passport.trim().toLowerCase() });
        }
        if (query.firstName && query.lastName) {
          hasCriteria = true;
          const byName = new Brackets((n) => {
            n.where('lower(p.firstName) = :fn', { fn: query.firstName!.trim().toLowerCase() }).andWhere('lower(p.lastName) = :ln', {
              ln: query.lastName!.trim().toLowerCase(),
            });
            if (query.birthDate) n.andWhere('p.birthDate = :bd', { bd: query.birthDate.slice(0, 10) });
          });
          w.orWhere(byName);
        }
      }),
    );
    if (!hasCriteria) return [];
    return qb.orderBy('p.createdAt', 'DESC').take(DUPLICATE_LIMIT).getMany();
  }

  /** Transaction-aware create used both by the REST endpoint and the checkout flow. */
  async createWithManager(manager: EntityManager, dto: CreatePatientDto, actorId: string, meta: RequestMeta): Promise<Patient> {
    await this.geo.assertPlace(dto.regionId, dto.districtId);
    const repo = manager.getRepository(Patient);
    const avatar = dto.avatar ? await this.images.save(dto.avatar, 'patients') : null;
    const inserted = await repo.save(repo.create({ ...dto, avatar, createdById: actorId }));
    const patient = await this.findOne(inserted.id, manager);
    await this.audit.log(
      {
        userId: actorId,
        action: AuditAction.CREATE,
        module: AUDIT_MODULES.PATIENTS,
        entity: 'Patient',
        entityId: patient.id,
        newValue: { patientCode: patient.patientCode, firstName: patient.firstName, lastName: patient.lastName, phone: patient.phone },
        description: `Patient created: ${patient.lastName} ${patient.firstName} (${patient.patientCode})`,
        meta,
      },
      manager,
    );
    return patient;
  }

  create(dto: CreatePatientDto, actorId: string, meta: RequestMeta): Promise<Patient> {
    return this.dataSource.transaction((manager) => this.createWithManager(manager, dto, actorId, meta));
  }

  /**
   * Deletes a patient without any history (spec §8.2): no payment (deleted ones included), ticket, visit, appointment or package
   * contract — otherwise 409 PATIENT_HAS_HISTORY. Kiosk requests reach a patient only through a payment.
   * Organization-contract list rows go with the patient (ON DELETE CASCADE).
   */
  async remove(id: string, actorId: string, meta: RequestMeta): Promise<{ ok: true }> {
    await this.dataSource.transaction(async (manager) => {
      const patient = await manager.getRepository(Patient).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!patient) throw new NotFoundException('Patient not found');
      const [{ used, memberships }] = await manager.query<{ used: boolean; memberships: number }[]>(
        `SELECT EXISTS (SELECT 1 FROM payments WHERE patient_id = $1)
             OR EXISTS (SELECT 1 FROM queue_tickets WHERE patient_id = $1)
             OR EXISTS (SELECT 1 FROM visits WHERE patient_id = $1)
             OR EXISTS (SELECT 1 FROM appointments WHERE patient_id = $1)
             OR EXISTS (SELECT 1 FROM patient_contracts WHERE patient_id = $1) AS used,
                (SELECT count(*)::int FROM contract_clients WHERE patient_id = $1) AS memberships`,
        [id],
      );
      if (used) {
        throw new ConflictException({
          code: 'PATIENT_HAS_HISTORY',
          message: 'Bemorning to‘lov, navbat, ko‘rik, qabulga yozilish yoki shartnoma tarixi bor — uni o‘chirib bo‘lmaydi',
        });
      }
      await manager.getRepository(Patient).delete(id);
      await this.audit.log(
        {
          userId: actorId,
          action: AuditAction.DELETE,
          module: AUDIT_MODULES.PATIENTS,
          entity: 'Patient',
          entityId: id,
          oldValue: {
            patientCode: patient.patientCode,
            lastName: patient.lastName,
            firstName: patient.firstName,
            middleName: patient.middleName,
            birthDate: patient.birthDate,
            gender: patient.gender,
            phone: patient.phone,
            regionId: patient.regionId,
            districtId: patient.districtId,
            address: patient.address,
            passport: patient.passport,
            orgContractMemberships: memberships,
          },
          description: `Patient deleted: ${patient.lastName} ${patient.firstName} (${patient.patientCode})`,
          meta,
        },
        manager,
      );
    });
    return { ok: true };
  }

  async update(id: string, dto: UpdatePatientDto, actorId: string, meta: RequestMeta): Promise<Patient> {
    const patient = await this.repo.findOne({ where: { id } });
    if (!patient) throw new NotFoundException('Patient not found');
    // Patronymic and date of birth are required: a PATCH may omit them, but may not clear them.
    if (dto.middleName === null || dto.birthDate === null) {
      throw new BadRequestException('Otasining ismi va tug‘ilgan sana majburiy');
    }
    const before = { ...patient };
    const { avatar, ...fields } = dto;
    Object.assign(patient, fields);
    // A new region without a district drops the old district, which belongs to another region
    if (dto.regionId !== undefined && dto.regionId !== before.regionId && dto.districtId === undefined) patient.districtId = null;
    if (dto.regionId !== undefined || dto.districtId !== undefined) await this.geo.assertPlace(patient.regionId, patient.districtId);
    if (avatar !== undefined) patient.avatar = avatar ? await this.images.save(avatar, 'patients') : null;
    await this.repo.save(patient);
    const diff = diffObjects(before, patient, FIELDS);
    if (Object.keys(diff.newValue).length) {
      await this.audit.log({
        userId: actorId,
        action: AuditAction.UPDATE,
        module: AUDIT_MODULES.PATIENTS,
        entity: 'Patient',
        entityId: id,
        ...diff,
        description: `Patient updated: ${patient.lastName} ${patient.firstName}`,
        meta,
      });
    }
    return this.findOne(id);
  }
}
