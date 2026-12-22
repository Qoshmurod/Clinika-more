import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { extname } from 'path';
import { DataSource, EntityManager, Not } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike, PaginationQueryDto, resolveSort } from '../../common/dto/pagination-query.dto';
import { MAX_IMPORT_ERRORS, PersonTable, readPersonTable } from '../../common/files/person-table';
import { DOC_NOT_SUPPORTED } from '../../common/files/table-reader';
import { assertFileType, CLIENT_LIST_KINDS, DOCUMENT_KINDS, fileOf, mimeOf, UploadedFileMap, uploadedName } from '../../common/files/upload';
import { TelegramNotifier } from '../../common/notifications/telegram-notifier';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { formatMoney } from '../../common/utils/money.util';
import { pickUserRef } from '../../common/utils/person.util';
import { dateInTz } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService, diffObjects } from '../audit/audit.service';
import { Patient } from '../patients/entities/patient.entity';
import { Contract } from '../payments/entities/contract.entity';
import { Payment } from '../payments/entities/payment.entity';
import { SettingsService } from '../settings/settings.service';
import { ClientImportService, ImportResult } from './client-import.service';
import { AddContractClientDto, CreateOrgContractDto, OrgContractQueryDto, UpdateOrgContractDto } from './dto/org-contract.dto';
import { alertToSend, BALANCE_LEVEL, BalanceLevel, contractBalance, ContractBalance, DEFAULT_ALERT_PERCENT } from './domain/contract-balance';
import { ContractClient } from './entities/contract-client.entity';

export interface OrgContractRef {
  id: string;
  contractNumber: string;
  organization: string | null;
}

export interface OrgContractView extends OrgContractRef {
  branchId: string;
  startDate: string | null;
  endDate: string | null;
  isActive: boolean;
  /** Active and within its period today — may be chosen at checkout. */
  usable: boolean;
  note: string | null;
  hasFile: boolean;
  fileName: string | null;
  fileMime: string | null;
  fileSize: number | null;
  clientsFileName: string | null;
  clientsCount: number;
  paymentsCount: number;
  /** Null when the contract has no amount (no limit). */
  balance: ContractBalance | null;
  alertPercent: number;
  createdBy: { id: string; firstName: string; lastName: string } | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface OrgContractOption extends OrgContractRef {
  clientsCount: number;
  /** Null when the contract has no amount (no limit) — the checkout warns at level 1 and 2. */
  balance: ContractBalance | null;
  /** Only with `patientId`: the patient is on the list (a contract without a list admits everyone — `clientsCount = 0`). */
  isMember?: boolean;
}

export interface ContractClientView {
  id: string;
  patientId: string;
  patientCode: string;
  firstName: string;
  lastName: string;
  middleName: string | null;
  phone: string | null;
  birthDate: string | null;
  position: string | null;
  note: string | null;
  createdAt: Date;
}

export interface OrgContractUploadResult {
  contract: OrgContractView;
  import: ImportResult | null;
}

interface StoredFile {
  name: string;
  mime: string;
  size: number;
  data: Buffer;
}

interface Uploads {
  contractFile: StoredFile | null;
  clients: { name: string; table: PersonTable } | null;
}

const SORTS = { createdAt: 'c.createdAt', contractNumber: 'c.contractNumber', organization: 'c.organization', endDate: 'c.endDate' };
const CLIENT_SORTS = { createdAt: 'cc.createdAt', lastName: 'p.lastName', position: 'cc.position' };
const AUDIT_FIELDS = ['contractNumber', 'organization', 'startDate', 'endDate', 'note', 'isActive', 'amountLimit', 'alertPercent'];

type Counts = { clients: number; payments: number; used: number };

/** What a contract's live CONTRACT payments used: total minus refunds (a soft-deleted payment uses nothing). */
const USED_SQL = `SELECT pay.contract_id AS id, COALESCE(SUM(pay.total_amount - pay.refunded_amount), 0)::float8 AS used
  FROM payments pay WHERE pay.contract_id = ANY($1::uuid[]) AND pay.deleted_at IS NULL GROUP BY pay.contract_id`;

/** Active and within its inclusive period on `today` (clinic-local YYYY-MM-DD). */
export const isContractUsable = (c: Pick<Contract, 'isActive' | 'startDate' | 'endDate'>, today: string): boolean =>
  c.isActive && (!c.startDate || c.startDate <= today) && (!c.endDate || c.endDate >= today);

const USABLE_SQL = 'c.isActive = true AND (c.startDate IS NULL OR c.startDate <= :today) AND (c.endDate IS NULL OR c.endDate >= :today)';
const day = (v: string | null | undefined): string | null => (v ? v.slice(0, 10) : null);
const contractLabel = (c: Pick<Contract, 'organization' | 'contractNumber'>): string => c.organization ?? c.contractNumber;

/** Admin Telegram text (Uzbek, like the other admin alerts). */
export const balanceAlertText = (c: Pick<Contract, 'organization' | 'contractNumber'>, b: ContractBalance, level: BalanceLevel): string => {
  const head = `«${contractLabel(c)}» shartnomasi (№ ${c.contractNumber})`;
  const sums = `Shartnoma summasi: ${formatMoney(b.amountLimit)} so‘m\nIshlatildi: ${formatMoney(b.used)} so‘m (${b.usedPercent}%)\nQoldiq: ${formatMoney(b.remaining)} so‘m`;
  return level === BALANCE_LEVEL.EXHAUSTED
    ? `⛔ ${head} summasi tugadi.\n${sums}\nTashkilot bilan hisob-kitobni tekshiring.`
    : `⚠️ ${head}: summaning ${b.usedPercent}% ishlatildi.\n${sums}`;
};

/** Organization contracts (spec §6): CRUD, the contract file, the client list and the checkout rules built on it. */
@Injectable()
export class OrganizationContractsService {
  private readonly logger = new Logger('ContractBalance');

  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly clientImport: ClientImportService,
    private readonly telegram: TelegramNotifier,
  ) {}

  async findAll(query: OrgContractQueryDto): Promise<Paginated<OrgContractView>> {
    const today = dateInTz(await this.settings.getTimezone());
    const qb = this.baseQuery();
    if (query.search) {
      qb.andWhere("(c.contractNumber ILIKE :s ESCAPE '\\' OR c.organization ILIKE :s ESCAPE '\\')", { s: `%${escapeLike(query.search)}%` });
    }
    if (query.active !== undefined) qb.andWhere('c.isActive = :active', { active: query.active });
    qb.orderBy(resolveSort(query.sortBy, SORTS), query.sortOrder).addOrderBy('c.id').skip(query.skip).take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    const counts = await this.countsOf(rows.map((r) => r.id));
    return paginated(rows.map((r) => this.present(r, counts, today)), total, query.page, query.limit);
  }

  /** Usable contracts for checkout / package-contract selects; `isMember` when a patient is given. */
  async options(patientId?: string): Promise<OrgContractOption[]> {
    const today = dateInTz(await this.settings.getTimezone());
    const qb = this.dataSource
      .getRepository(Contract)
      .createQueryBuilder('c')
      .leftJoin(ContractClient, 'cc', 'cc.contractId = c.id')
      .select('c.id', 'id')
      .addSelect('c.contractNumber', 'contractNumber')
      .addSelect('c.organization', 'organization')
      .addSelect('count(cc.id)::int', 'clientsCount')
      .addSelect('c.amountLimit', 'amountLimit')
      .addSelect('c.alertPercent', 'alertPercent')
      .where(USABLE_SQL, { today })
      .groupBy('c.id')
      .orderBy('c.organization', 'ASC', 'NULLS LAST')
      .addOrderBy('c.contractNumber', 'ASC');
    if (patientId) qb.addSelect('coalesce(bool_or(cc.patientId = :patientId), false)', 'isMember').setParameter('patientId', patientId);
    const rows = await qb.getRawMany<OrgContractOption & { amountLimit: string | null; alertPercent: number }>();
    const used = await this.usedOf(rows.filter((r) => r.amountLimit !== null).map((r) => r.id));
    return rows.map(({ amountLimit, alertPercent, ...r }) => ({
      ...r,
      balance: contractBalance(amountLimit === null ? null : Number(amountLimit), used.get(r.id) ?? 0, alertPercent),
    }));
  }

  async findOne(id: string, manager: EntityManager = this.dataSource.manager): Promise<OrgContractView> {
    const contract = await this.baseQuery(manager).where('c.id = :id', { id }).getOne();
    if (!contract) throw new NotFoundException('Contract not found');
    const today = dateInTz(await this.settings.getTimezone());
    return this.present(contract, await this.countsOf([id], manager), today);
  }

  async clients(id: string, query: PaginationQueryDto): Promise<Paginated<ContractClientView>> {
    await this.get(this.dataSource.manager, id);
    const qb = this.dataSource
      .getRepository(ContractClient)
      .createQueryBuilder('cc')
      .innerJoin('cc.patient', 'p')
      .addSelect(['p.id', 'p.patientCode', 'p.firstName', 'p.lastName', 'p.middleName', 'p.phone', 'p.birthDate'])
      .where('cc.contractId = :id', { id });
    if (query.search) {
      qb.andWhere(
        "(p.lastName ILIKE :s ESCAPE '\\' OR p.firstName ILIKE :s ESCAPE '\\' OR p.patientCode ILIKE :s ESCAPE '\\' OR p.phone ILIKE :s ESCAPE '\\' OR cc.position ILIKE :s ESCAPE '\\')",
        { s: `%${escapeLike(query.search)}%` },
      );
    }
    qb.orderBy(resolveSort(query.sortBy, CLIENT_SORTS), query.sortOrder)
      .addOrderBy('p.lastName', 'ASC')
      .addOrderBy('cc.id', 'ASC')
      .skip(query.skip)
      .take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    return paginated(rows.map(presentClient), total, query.page, query.limit);
  }

  /** The stored contract document (bytes are loaded only here). */
  async file(id: string): Promise<{ name: string; mime: string; data: Buffer }> {
    const contract = await this.dataSource
      .getRepository(Contract)
      .createQueryBuilder('c')
      .addSelect('c.fileData')
      .where('c.id = :id', { id })
      .getOne();
    if (!contract) throw new NotFoundException('Contract not found');
    if (!contract.fileData || !contract.fileName) throw new NotFoundException('Contract file not found');
    return { name: contract.fileName, mime: contract.fileMime ?? 'application/octet-stream', data: contract.fileData };
  }

  async create(dto: CreateOrgContractDto, files: UploadedFileMap | undefined, user: AuthUser, meta: RequestMeta): Promise<OrgContractUploadResult> {
    const uploads = await this.readUploads(files);
    this.assertPeriod(day(dto.startDate), day(dto.endDate));
    const { id, imported } = await this.dataSource.transaction(async (manager) => {
      await this.assertNumberFree(manager, dto.contractNumber);
      const repo = manager.getRepository(Contract);
      const contract = await repo.save(
        repo.create({
          contractNumber: dto.contractNumber,
          organization: dto.organization,
          startDate: day(dto.startDate),
          endDate: day(dto.endDate),
          note: dto.note ?? null,
          isActive: dto.isActive ?? true,
          amountLimit: dto.amountLimit ?? null,
          alertPercent: dto.alertPercent ?? DEFAULT_ALERT_PERCENT,
          alertLevel: 0,
          ...this.fileColumns(uploads.contractFile),
          clientsFileName: null,
          createdById: user.id,
        }),
      );
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.CREATE,
          module: AUDIT_MODULES.ORG_CONTRACTS,
          entity: 'OrganizationContract',
          entityId: contract.id,
          newValue: { ...this.snapshot(contract), fileName: contract.fileName },
          description: `Organization contract ${contract.contractNumber} (${contract.organization}) created`,
          meta,
        },
        manager,
      );
      const imported = uploads.clients ? await this.importClients(manager, contract, uploads.clients, user, meta) : null;
      return { id: contract.id, imported };
    });
    return { contract: await this.findOne(id), import: imported };
  }

  async update(id: string, dto: UpdateOrgContractDto, user: AuthUser, meta: RequestMeta): Promise<OrgContractView> {
    await this.dataSource.transaction(async (manager) => {
      const contract = await this.get(manager, id, true);
      const before = this.snapshot(contract);
      const patch: Partial<Contract> = {};
      if (dto.contractNumber !== undefined && dto.contractNumber !== contract.contractNumber) {
        await this.assertNumberFree(manager, dto.contractNumber, id);
        patch.contractNumber = dto.contractNumber;
      }
      if (dto.organization !== undefined) patch.organization = dto.organization;
      if (dto.startDate !== undefined) patch.startDate = day(dto.startDate);
      if (dto.endDate !== undefined) patch.endDate = day(dto.endDate);
      if (dto.note !== undefined) patch.note = dto.note;
      if (dto.isActive !== undefined) patch.isActive = dto.isActive;
      if (dto.amountLimit !== undefined && dto.amountLimit !== contract.amountLimit) patch.amountLimit = dto.amountLimit;
      if (dto.alertPercent !== undefined && dto.alertPercent !== contract.alertPercent) patch.alertPercent = dto.alertPercent;
      const after = { ...contract, ...patch };
      this.assertPeriod(after.startDate, after.endDate);
      if (!Object.keys(patch).length) return;
      await manager.getRepository(Contract).update(id, patch);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.ORG_CONTRACTS,
          entity: 'OrganizationContract',
          entityId: id,
          ...diffObjects(before, this.snapshot(after), AUDIT_FIELDS),
          description: `Organization contract ${after.contractNumber} updated`,
          meta,
        },
        manager,
      );
    });
    // A new amount or threshold may lower the level (the alert can fire again later) or raise it (alert now).
    await this.checkBalances([id]);
    return this.findOne(id);
  }

  /** multipart: `contract` replaces the document, `clients` adds a list. */
  async uploadFiles(id: string, files: UploadedFileMap | undefined, user: AuthUser, meta: RequestMeta): Promise<OrgContractUploadResult> {
    const uploads = await this.readUploads(files);
    if (!uploads.contractFile && !uploads.clients) throw new BadRequestException('Fayl yuborilmagan');
    const imported = await this.dataSource.transaction(async (manager) => {
      const contract = await this.get(manager, id, true);
      if (uploads.contractFile) {
        const columns = this.fileColumns(uploads.contractFile);
        await manager.getRepository(Contract).update(id, columns);
        await this.audit.log(
          {
            userId: user.id,
            action: AuditAction.UPLOAD,
            module: AUDIT_MODULES.ORG_CONTRACTS,
            entity: 'OrganizationContract',
            entityId: id,
            oldValue: { fileName: contract.fileName, fileSize: contract.fileSize },
            newValue: { fileName: columns.fileName, fileSize: columns.fileSize },
            description: `Organization contract ${contract.contractNumber}: file ${columns.fileName} uploaded`,
            meta,
          },
          manager,
        );
      }
      return uploads.clients ? this.importClients(manager, contract, uploads.clients, user, meta) : null;
    });
    return { contract: await this.findOne(id), import: imported };
  }

  async addClient(id: string, dto: AddContractClientDto, user: AuthUser, meta: RequestMeta): Promise<ContractClientView> {
    const clientId = await this.dataSource.transaction(async (manager) => {
      const contract = await this.get(manager, id, true);
      const patient = await manager.getRepository(Patient).findOne({ where: { id: dto.patientId }, select: { id: true, patientCode: true } });
      if (!patient) throw new NotFoundException('Patient not found');
      const repo = manager.getRepository(ContractClient);
      if (await repo.exists({ where: { contractId: id, patientId: dto.patientId } })) {
        throw new ConflictException('Bemor allaqachon shartnoma ro‘yxatida');
      }
      const saved = await repo.save(repo.create({ contractId: id, patientId: dto.patientId, position: dto.position ?? null, note: dto.note ?? null }));
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.CREATE,
          module: AUDIT_MODULES.ORG_CONTRACTS,
          entity: 'ContractClient',
          entityId: id,
          newValue: { patientId: patient.id, patientCode: patient.patientCode, position: saved.position },
          description: `Organization contract ${contract.contractNumber}: client ${patient.patientCode} added`,
          meta,
        },
        manager,
      );
      return saved.id;
    });
    const row = await this.dataSource
      .getRepository(ContractClient)
      .createQueryBuilder('cc')
      .innerJoinAndSelect('cc.patient', 'p')
      .where('cc.id = :clientId', { clientId })
      .getOneOrFail();
    return presentClient(row);
  }

  async removeClient(id: string, clientId: string, user: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    await this.dataSource.transaction(async (manager) => {
      const contract = await this.get(manager, id, true);
      const repo = manager.getRepository(ContractClient);
      const client = await repo.findOne({ where: { id: clientId, contractId: id }, relations: { patient: true } });
      if (!client) throw new NotFoundException('Client not found');
      await repo.delete(client.id);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.DELETE,
          module: AUDIT_MODULES.ORG_CONTRACTS,
          entity: 'ContractClient',
          entityId: id,
          oldValue: { patientId: client.patientId, patientCode: client.patient?.patientCode ?? null, position: client.position },
          description: `Organization contract ${contract.contractNumber}: client ${client.patient?.patientCode ?? client.patientId} removed`,
          meta,
        },
        manager,
      );
    });
    return { ok: true };
  }

  /** A contract with payments (also deleted ones) or package contracts it pays for cannot be deleted — deactivate it instead. */
  async remove(id: string, user: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    await this.dataSource.transaction(async (manager) => {
      const contract = await this.get(manager, id, true);
      const [{ used }] = await manager.query<{ used: boolean }[]>(
        `SELECT EXISTS (SELECT 1 FROM payments WHERE contract_id = $1) OR EXISTS (SELECT 1 FROM patient_contracts WHERE payer_contract_id = $1) AS used`,
        [id],
      );
      if (used) {
        throw new ConflictException({
          code: 'CONTRACT_HAS_PAYMENTS',
          message: 'Shartnoma bo‘yicha to‘lovlar bor — o‘chirish o‘rniga uni nofaol qiling',
        });
      }
      const clients = await manager.getRepository(ContractClient).count({ where: { contractId: id } });
      await manager.getRepository(Contract).delete(id);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.DELETE,
          module: AUDIT_MODULES.ORG_CONTRACTS,
          entity: 'OrganizationContract',
          entityId: id,
          oldValue: { ...this.snapshot(contract), fileName: contract.fileName, clientsCount: clients },
          description: `Organization contract ${contract.contractNumber} deleted`,
          meta,
        },
        manager,
      );
    });
    return { ok: true };
  }

  /**
   * Checkout / payment rule (spec §6.4, §6.7): the contract exists, is active and within its period (else 400
   * CONTRACT_INACTIVE); a contract with a client list admits only listed patients — a patient being created in the same
   * request (`patientId = null`) is not on it yet (else 409 NOT_IN_CONTRACT_LIST).
   */
  async assertContractUsable(manager: EntityManager, contractId: string, patientId: string | null): Promise<Contract> {
    const contract = await manager.getRepository(Contract).findOne({ where: { id: contractId } });
    if (!contract) throw new BadRequestException({ code: 'CONTRACT_INACTIVE', message: 'Tashkilot shartnomasi topilmadi' });
    const today = dateInTz(await this.settings.getTimezone());
    if (!isContractUsable(contract, today)) {
      throw new BadRequestException({
        code: 'CONTRACT_INACTIVE',
        message: `«${contractLabel(contract)}» shartnomasi faol emas yoki muddati tugagan`,
      });
    }
    const repo = manager.getRepository(ContractClient);
    if (await repo.exists({ where: { contractId } })) {
      const member = patientId ? await repo.exists({ where: { contractId, patientId } }) : false;
      if (!member) {
        throw new ConflictException({
          code: 'NOT_IN_CONTRACT_LIST',
          message: `Bemor «${contractLabel(contract)}» shartnomasi ro‘yxatida yo‘q`,
        });
      }
    }
    return contract;
  }

  /** Usable contracts each patient is listed on (patient search badge, spec §6.5) — one query. */
  async membershipsOf(patientIds: string[]): Promise<Map<string, OrgContractRef[]>> {
    const out = new Map<string, OrgContractRef[]>();
    if (!patientIds.length) return out;
    const today = dateInTz(await this.settings.getTimezone());
    const rows = await this.dataSource
      .getRepository(ContractClient)
      .createQueryBuilder('cc')
      .innerJoin('cc.contract', 'c')
      .select('cc.patientId', 'patientId')
      .addSelect('c.id', 'id')
      .addSelect('c.contractNumber', 'contractNumber')
      .addSelect('c.organization', 'organization')
      .where('cc.patientId IN (:...patientIds)', { patientIds })
      .andWhere(USABLE_SQL, { today })
      .orderBy('c.contractNumber', 'ASC')
      .getRawMany<OrgContractRef & { patientId: string }>();
    for (const { patientId, ...ref } of rows) out.set(patientId, [...(out.get(patientId) ?? []), ref]);
    return out;
  }

  private baseQuery(manager: EntityManager = this.dataSource.manager) {
    return manager
      .getRepository(Contract)
      .createQueryBuilder('c')
      .leftJoin('c.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName']);
  }

  private async get(manager: EntityManager, id: string, lock = false): Promise<Contract> {
    const contract = await manager.getRepository(Contract).findOne({ where: { id }, lock: lock ? { mode: 'pessimistic_write' } : undefined });
    if (!contract) throw new NotFoundException('Contract not found');
    return contract;
  }

  private async countsOf(ids: string[], manager: EntityManager = this.dataSource.manager): Promise<Map<string, Counts>> {
    const out = new Map<string, Counts>(ids.map((id) => [id, { clients: 0, payments: 0, used: 0 }]));
    if (!ids.length) return out;
    const [clients, payments, used] = await Promise.all([
      manager
        .getRepository(ContractClient)
        .createQueryBuilder('cc')
        .select('cc.contractId', 'id')
        .addSelect('count(*)::int', 'n')
        .where('cc.contractId IN (:...ids)', { ids })
        .groupBy('cc.contractId')
        .getRawMany<{ id: string; n: number }>(),
      // live payments only (a soft-deleted payment is gone for the user); the delete guard still counts them all
      manager
        .getRepository(Payment)
        .createQueryBuilder('pay')
        .select('pay.contractId', 'id')
        .addSelect('count(*)::int', 'n')
        .where('pay.contractId IN (:...ids)', { ids })
        .andWhere('pay.deletedAt IS NULL')
        .groupBy('pay.contractId')
        .getRawMany<{ id: string; n: number }>(),
      this.usedOf(ids, manager),
    ]);
    clients.forEach((r) => (out.get(r.id)!.clients = r.n));
    payments.forEach((r) => (out.get(r.id)!.payments = r.n));
    used.forEach((v, id) => (out.get(id)!.used = v));
    return out;
  }

  /** Amount used by each contract's live CONTRACT payments. */
  private async usedOf(ids: string[], manager: EntityManager = this.dataSource.manager): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const rows = await manager.query<{ id: string; used: number }[]>(USED_SQL, [ids]);
    return new Map(rows.map((r) => [r.id, Number(r.used)]));
  }

  /**
   * Compares each contract with an amount (all, or `ids`) against its last alert: a rise sends one Telegram message to
   * the admin chat and stores the level; a fall only stores it. Runs every few minutes and after a contract is edited.
   * The stored level moves only with a conditional UPDATE, so two runs never send the same alert twice.
   */
  async checkBalances(ids?: string[]): Promise<number> {
    const qb = this.dataSource.getRepository(Contract).createQueryBuilder('c').where('c.amountLimit IS NOT NULL');
    if (ids) {
      if (!ids.length) return 0;
      qb.andWhere('c.id IN (:...ids)', { ids });
    }
    const contracts = await qb.getMany();
    const used = await this.usedOf(contracts.map((c) => c.id));
    let sent = 0;
    for (const c of contracts) {
      const balance = contractBalance(c.amountLimit, used.get(c.id) ?? 0, c.alertPercent)!;
      if (balance.level === c.alertLevel) continue;
      const moved = await this.dataSource.query<unknown[]>(
        `UPDATE contracts SET alert_level = $2 WHERE id = $1 AND alert_level = $3 RETURNING id`,
        [c.id, balance.level, c.alertLevel],
      );
      // pg returns [rows, count] for UPDATE ... RETURNING through TypeORM's query()
      const changed = Array.isArray(moved[0]) ? (moved[0] as unknown[]).length > 0 : moved.length > 0;
      if (!changed) continue;
      const level = alertToSend(balance.level, c.alertLevel);
      if (level === null || !c.isActive) continue;
      if (await this.telegram.send(balanceAlertText(c, balance, level))) sent++;
      else this.logger.warn(`Contract ${c.contractNumber}: balance alert not sent (Telegram off or failed)`);
    }
    return sent;
  }

  private present(c: Contract, counts: Map<string, Counts>, today: string): OrgContractView {
    const n = counts.get(c.id) ?? { clients: 0, payments: 0, used: 0 };
    return {
      id: c.id,
      branchId: c.branchId,
      contractNumber: c.contractNumber,
      organization: c.organization,
      startDate: c.startDate,
      endDate: c.endDate,
      isActive: c.isActive,
      usable: isContractUsable(c, today),
      note: c.note,
      hasFile: Boolean(c.fileName),
      fileName: c.fileName,
      fileMime: c.fileMime,
      fileSize: c.fileSize,
      clientsFileName: c.clientsFileName,
      clientsCount: n.clients,
      paymentsCount: n.payments,
      balance: contractBalance(c.amountLimit, n.used, c.alertPercent),
      alertPercent: c.alertPercent,
      createdBy: pickUserRef(c.createdBy),
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    };
  }

  private snapshot(
    c: Pick<Contract, 'contractNumber' | 'organization' | 'startDate' | 'endDate' | 'note' | 'isActive' | 'amountLimit' | 'alertPercent'>,
  ): Record<string, unknown> {
    return {
      contractNumber: c.contractNumber,
      organization: c.organization,
      startDate: c.startDate,
      endDate: c.endDate,
      note: c.note,
      isActive: c.isActive,
      amountLimit: c.amountLimit,
      alertPercent: c.alertPercent,
    };
  }

  private fileColumns(file: StoredFile | null): Pick<Contract, 'fileName' | 'fileMime' | 'fileSize' | 'fileData'> {
    return file
      ? { fileName: file.name, fileMime: file.mime, fileSize: file.size, fileData: file.data }
      : { fileName: null, fileMime: null, fileSize: null, fileData: null };
  }

  private assertPeriod(start: string | null, end: string | null): void {
    if (start && end && start > end) throw new BadRequestException('Shartnoma boshlanish sanasi tugash sanasidan keyin bo‘lmasin');
  }

  private async assertNumberFree(manager: EntityManager, contractNumber: string, exceptId?: string): Promise<void> {
    const taken = await manager.getRepository(Contract).exists({ where: { contractNumber, ...(exceptId ? { id: Not(exceptId) } : {}) } });
    if (taken) throw new ConflictException(`«${contractNumber}» raqamli shartnoma allaqachon mavjud`);
  }

  /** Validates and parses every upload before the transaction starts (a bad file never leaves half-written data). */
  private async readUploads(files: UploadedFileMap | undefined): Promise<Uploads> {
    const contract = fileOf(files, 'contract');
    const clients = fileOf(files, 'clients');
    const contractFile = contract
      ? { name: uploadedName(contract), mime: mimeOf(assertFileType(contract, DOCUMENT_KINDS)), size: contract.size, data: contract.buffer }
      : null;
    if (!clients) return { contractFile, clients: null };
    const name = uploadedName(clients);
    if (extname(name).toLowerCase() === '.doc') throw new BadRequestException(DOC_NOT_SUPPORTED);
    assertFileType(clients, CLIENT_LIST_KINDS);
    const table = await readPersonTable(clients.buffer, name);
    if (!table.drafts.length) throw new BadRequestException({ message: 'Ro‘yxatda mijoz topilmadi', details: table.errors });
    return { contractFile, clients: { name, table } };
  }

  private async importClients(
    manager: EntityManager,
    contract: Contract,
    upload: { name: string; table: PersonTable },
    user: AuthUser,
    meta: RequestMeta,
  ): Promise<ImportResult> {
    const { table } = upload;
    const { ambiguous, ...attached } = await this.clientImport.attach(manager, contract.id, table.drafts, user.id);
    const errors = [
      ...table.errors,
      ...ambiguous.map((a) => ({
        row: table.draftRows[a.index],
        message: `Bir nechta mos bemor bor (${a.patientCodes.join(', ')}) — keraklisini ro‘yxatga qo‘lda qo‘shing`,
      })),
    ]
      .sort((x, y) => x.row - y.row)
      .slice(0, MAX_IMPORT_ERRORS);
    const result: ImportResult = { ...attached, total: table.total, skipped: table.skipped + ambiguous.length, columns: table.columns, errors };
    await manager.getRepository(Contract).update(contract.id, { clientsFileName: upload.name });
    await this.audit.log(
      {
        userId: user.id,
        action: AuditAction.IMPORT,
        module: AUDIT_MODULES.ORG_CONTRACTS,
        entity: 'OrganizationContract',
        entityId: contract.id,
        newValue: {
          file: upload.name,
          total: result.total,
          created: result.created,
          linked: result.linked,
          alreadyInList: result.alreadyInList,
          skipped: result.skipped,
          ambiguous: ambiguous.length,
        },
        description: `Organization contract ${contract.contractNumber}: client list ${upload.name} imported (${result.total} rows)`,
        meta,
      },
      manager,
    );
    return result;
  }
}

const presentClient = (cc: ContractClient): ContractClientView => ({
  id: cc.id,
  patientId: cc.patientId,
  patientCode: cc.patient!.patientCode,
  firstName: cc.patient!.firstName,
  lastName: cc.patient!.lastName,
  middleName: cc.patient!.middleName,
  phone: cc.patient!.phone,
  birthDate: cc.patient!.birthDate,
  position: cc.position,
  note: cc.note,
  createdAt: cc.createdAt,
});
