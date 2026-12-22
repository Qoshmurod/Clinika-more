import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { roundMoney, sumMoney } from '../../common/utils/money.util';
import { pickUserRef } from '../../common/utils/person.util';
import { dateInTz, dayRangeToUtc } from '../../common/utils/time.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { Contract } from '../payments/entities/contract.entity';
import { SettingsService } from '../settings/settings.service';
import { closingBalance, monthBounds, previousMonth, ReconciliationEntry } from './domain/statement';
import { CreateSettlementDto, SaveRequisitesDto } from './dto/contract-documents.dto';
import { ContractRequisites } from './entities/contract-requisites.entity';
import { ContractSettlement } from './entities/contract-settlement.entity';

export interface ContractHead {
  id: string;
  contractNumber: string;
  organization: string;
  startDate: string | null;
  endDate: string | null;
  requisites: Omit<ContractRequisites, 'contract' | 'contractId' | 'updatedAt'> | null;
}

export interface StatementLine {
  serviceName: string;
  serviceCode: string;
  unit: string | null;
  quantity: number;
  /** Average price per unit in the period (amount / quantity). */
  price: number;
  amount: number;
}

export interface RegisterRow {
  day: string;
  receiptNumber: string;
  patientCode: string;
  patientName: string;
  services: string;
  amount: number;
  refunded: number;
}

export interface MonthStatement {
  contract: ContractHead;
  month: string;
  dateFrom: string;
  dateTo: string;
  lines: StatementLine[];
  /** Gross amount of the services, before refunds. */
  servicesTotal: number;
  refunded: number;
  /** What the organization owes for the month: servicesTotal − refunded. */
  total: number;
  paymentsCount: number;
  patientsCount: number;
  register: RegisterRow[];
}

export interface Reconciliation {
  contract: ContractHead;
  dateFrom: string;
  dateTo: string;
  opening: number;
  entries: ReconciliationEntry[];
  debitTotal: number;
  creditTotal: number;
  /** Positive: the organization owes the clinic; negative: the clinic owes the organization (prepayment). */
  closing: number;
}

export interface MonthOverviewRow {
  contract: { id: string; contractNumber: string; organization: string; isActive: boolean };
  servicesTotal: number;
  paid: number;
  closing: number;
  paymentsCount: number;
}

export interface SettlementView {
  id: string;
  paidOn: string;
  amount: number;
  documentNumber: string | null;
  note: string | null;
  createdBy: { id: string; firstName: string; lastName: string } | null;
  createdAt: Date;
}

/** Live CONTRACT payments of a contract in [from, to): their net amount is total − refunded (same as the balance). */
const LIVE_PAYMENTS = `p.contract_id = $1 AND p.deleted_at IS NULL AND p.created_at >= $2 AND p.created_at < $3`;

/** Monthly act of completed works, invoice, patient register and reconciliation act for organization contracts. */
@Injectable()
export class ContractDocumentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  async defaultMonth(): Promise<string> {
    return previousMonth(dateInTz(await this.settings.getTimezone()));
  }

  async head(id: string, manager: EntityManager = this.dataSource.manager): Promise<ContractHead> {
    const c = await manager.getRepository(Contract).findOne({ where: { id } });
    if (!c) throw new NotFoundException('Contract not found');
    const r = await manager.getRepository(ContractRequisites).findOne({ where: { contractId: id } });
    return {
      id: c.id,
      contractNumber: c.contractNumber,
      organization: c.organization ?? c.contractNumber,
      startDate: c.startDate,
      endDate: c.endDate,
      requisites: r
        ? { taxId: r.taxId, address: r.address, bankName: r.bankName, bankAccount: r.bankAccount, bankMfo: r.bankMfo, directorName: r.directorName, accountantName: r.accountantName }
        : null,
    };
  }

  async saveRequisites(id: string, dto: SaveRequisitesDto, user: AuthUser, meta: RequestMeta): Promise<ContractHead> {
    await this.dataSource.transaction(async (manager) => {
      const before = await this.head(id, manager);
      await manager.getRepository(ContractRequisites).save({ contractId: id, ...dto });
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.ORG_CONTRACTS,
          entity: 'ContractRequisites',
          entityId: id,
          oldValue: before.requisites ?? {},
          newValue: { ...dto },
          description: `Organization requisites saved: ${before.contractNumber}`,
          meta,
        },
        manager,
      );
    });
    return this.head(id);
  }

  async settlements(id: string, dateFrom?: string, dateTo?: string): Promise<SettlementView[]> {
    await this.head(id);
    const qb = this.dataSource
      .getRepository(ContractSettlement)
      .createQueryBuilder('s')
      .leftJoin('s.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName'])
      .where('s.contractId = :id', { id });
    if (dateFrom) qb.andWhere('s.paidOn >= :dateFrom', { dateFrom: dateFrom.slice(0, 10) });
    if (dateTo) qb.andWhere('s.paidOn <= :dateTo', { dateTo: dateTo.slice(0, 10) });
    const rows = await qb.orderBy('s.paidOn', 'DESC').addOrderBy('s.createdAt', 'DESC').take(500).getMany();
    return rows.map((s) => ({ id: s.id, paidOn: s.paidOn, amount: s.amount, documentNumber: s.documentNumber, note: s.note, createdBy: pickUserRef(s.createdBy), createdAt: s.createdAt }));
  }

  async addSettlement(id: string, dto: CreateSettlementDto, user: AuthUser, meta: RequestMeta): Promise<SettlementView> {
    const tz = await this.settings.getTimezone();
    const paidOn = dto.paidOn.slice(0, 10);
    if (paidOn > dateInTz(tz)) throw new BadRequestException('The payment day is in the future');
    const saved = await this.dataSource.transaction(async (manager) => {
      const head = await this.head(id, manager);
      const repo = manager.getRepository(ContractSettlement);
      const row = await repo.save(repo.create({ contractId: id, paidOn, amount: roundMoney(dto.amount), documentNumber: dto.documentNumber ?? null, note: dto.note ?? null, createdById: user.id }));
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.PAYMENT,
          module: AUDIT_MODULES.ORG_CONTRACTS,
          entity: 'ContractSettlement',
          entityId: row.id,
          newValue: { contractNumber: head.contractNumber, paidOn, amount: row.amount, documentNumber: row.documentNumber },
          description: `Organization payment recorded: ${head.contractNumber} ${row.amount}`,
          meta,
        },
        manager,
      );
      return row;
    });
    return (await this.settlements(id)).find((s) => s.id === saved.id)!;
  }

  async removeSettlement(id: string, settlementId: string, user: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    await this.dataSource.transaction(async (manager) => {
      const row = await manager.getRepository(ContractSettlement).findOne({ where: { id: settlementId, contractId: id } });
      if (!row) throw new NotFoundException('Settlement not found');
      await manager.getRepository(ContractSettlement).delete(settlementId);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.DELETE,
          module: AUDIT_MODULES.ORG_CONTRACTS,
          entity: 'ContractSettlement',
          entityId: settlementId,
          oldValue: { paidOn: row.paidOn, amount: row.amount, documentNumber: row.documentNumber },
          description: `Organization payment removed: ${row.amount}`,
          meta,
        },
        manager,
      );
    });
    return { ok: true };
  }

  async monthStatement(id: string, month: string): Promise<MonthStatement> {
    const tz = await this.settings.getTimezone();
    const contract = await this.head(id);
    const { from, to } = monthBounds(month);
    const range = dayRangeToUtc(tz, from, to);
    const params = [id, range.from, range.to];
    const lines = await this.dataSource.query<{ name: string; code: string; unit: string | null; qty: string; amount: string }[]>(
      `SELECT pi.service_name AS name, pi.service_code AS code, pi.unit,
              sum(coalesce(pi.measure, pi.quantity)) AS qty, sum(pi.amount) AS amount
         FROM payment_items pi JOIN payments p ON p.id = pi.payment_id
        WHERE ${LIVE_PAYMENTS}
        GROUP BY pi.service_name, pi.service_code, pi.unit
        ORDER BY pi.service_name`,
      params,
    );
    const register = await this.dataSource.query<
      { day: string; receipt: string; code: string; last: string; first: string; middle: string | null; services: string; amount: string; refunded: string }[]
    >(
      `SELECT to_char(p.created_at AT TIME ZONE $4, 'YYYY-MM-DD') AS day, p.receipt_number AS receipt, pt.patient_code AS code,
              pt.last_name AS last, pt.first_name AS first, pt.middle_name AS middle,
              string_agg(pi.service_name, ', ' ORDER BY pi.service_name) AS services,
              p.total_amount AS amount, p.refunded_amount AS refunded
         FROM payments p
         JOIN patients pt ON pt.id = p.patient_id
         JOIN payment_items pi ON pi.payment_id = p.id
        WHERE ${LIVE_PAYMENTS}
        GROUP BY p.id, pt.id
        ORDER BY p.created_at, p.receipt_number`,
      [...params, tz],
    );
    const statementLines: StatementLine[] = lines.map((l) => {
      const quantity = Number(l.qty);
      const amount = roundMoney(Number(l.amount));
      return { serviceName: l.name, serviceCode: l.code, unit: l.unit, quantity, price: quantity ? roundMoney(amount / quantity) : amount, amount };
    });
    const servicesTotal = sumMoney(statementLines.map((l) => l.amount));
    const refunded = sumMoney(register.map((r) => Number(r.refunded)));
    return {
      contract,
      month,
      dateFrom: from,
      dateTo: to,
      lines: statementLines,
      servicesTotal,
      refunded,
      total: roundMoney(servicesTotal - refunded),
      paymentsCount: register.length,
      patientsCount: new Set(register.map((r) => r.code)).size,
      register: register.map((r) => ({
        day: r.day,
        receiptNumber: r.receipt,
        patientCode: r.code,
        patientName: [r.last, r.first, r.middle].filter(Boolean).join(' '),
        services: r.services,
        amount: Number(r.amount),
        refunded: Number(r.refunded),
      })),
    };
  }

  /** Debits: services by day (net of refunds); credits: the organization's payments. Opening = everything before. */
  async reconciliation(id: string, dateFrom: string, dateTo: string): Promise<Reconciliation> {
    if (dateTo < dateFrom) throw new BadRequestException('dateTo is before dateFrom');
    const tz = await this.settings.getTimezone();
    const contract = await this.head(id);
    const range = dayRangeToUtc(tz, dateFrom, dateTo);
    const [before] = await this.dataSource.query<{ debit: string; credit: string }[]>(
      `SELECT
         (SELECT coalesce(sum(p.total_amount - p.refunded_amount), 0) FROM payments p WHERE p.contract_id = $1 AND p.deleted_at IS NULL AND p.created_at < $2) AS debit,
         (SELECT coalesce(sum(s.amount), 0) FROM contract_settlements s WHERE s.contract_id = $1 AND s.paid_on < $3) AS credit`,
      [id, range.from, dateFrom],
    );
    const debits = await this.dataSource.query<{ day: string; n: number; amount: string }[]>(
      `SELECT to_char(p.created_at AT TIME ZONE $4, 'YYYY-MM-DD') AS day, count(*)::int AS n, sum(p.total_amount - p.refunded_amount) AS amount
         FROM payments p WHERE ${LIVE_PAYMENTS}
        GROUP BY 1 HAVING sum(p.total_amount - p.refunded_amount) <> 0 ORDER BY 1`,
      [id, range.from, range.to, tz],
    );
    const credits = await this.dataSource.query<{ day: string; amount: string; doc: string | null }[]>(
      `SELECT to_char(s.paid_on, 'YYYY-MM-DD') AS day, s.amount, s.document_number AS doc
         FROM contract_settlements s WHERE s.contract_id = $1 AND s.paid_on >= $2 AND s.paid_on <= $3 ORDER BY s.paid_on, s.created_at`,
      [id, dateFrom, dateTo],
    );
    const entries: ReconciliationEntry[] = [
      ...debits.map((d) => ({ day: d.day, text: `Ko‘rsatilgan xizmatlar (${d.n} ta chek)`, debit: roundMoney(Number(d.amount)), credit: 0 })),
      ...credits.map((c) => ({ day: c.day, text: c.doc ? `To‘lov, topshiriqnoma № ${c.doc}` : 'To‘lov', debit: 0, credit: roundMoney(Number(c.amount)) })),
    ].sort((a, b) => a.day.localeCompare(b.day) || b.debit - a.debit);
    const opening = roundMoney(Number(before.debit) - Number(before.credit));
    return {
      contract,
      dateFrom,
      dateTo,
      opening,
      entries,
      debitTotal: sumMoney(entries.map((e) => e.debit)),
      creditTotal: sumMoney(entries.map((e) => e.credit)),
      closing: closingBalance(opening, entries),
    };
  }

  /** Every contract with services or payments in the month, plus every active contract, with its closing balance. */
  async monthOverview(month: string): Promise<MonthOverviewRow[]> {
    const tz = await this.settings.getTimezone();
    const { from, to } = monthBounds(month);
    const range = dayRangeToUtc(tz, from, to);
    const rows = await this.dataSource.query<
      { id: string; number: string; org: string | null; active: boolean; services: string; n: number; paid: string; debit_all: string; credit_all: string }[]
    >(
      `SELECT c.id, c.contract_number AS number, c.organization AS org, c.is_active AS active,
              coalesce((SELECT sum(p.total_amount - p.refunded_amount) FROM payments p WHERE p.contract_id = c.id AND p.deleted_at IS NULL AND p.created_at >= $1 AND p.created_at < $2), 0) AS services,
              (SELECT count(*)::int FROM payments p WHERE p.contract_id = c.id AND p.deleted_at IS NULL AND p.created_at >= $1 AND p.created_at < $2) AS n,
              coalesce((SELECT sum(s.amount) FROM contract_settlements s WHERE s.contract_id = c.id AND s.paid_on >= $3 AND s.paid_on <= $4), 0) AS paid,
              coalesce((SELECT sum(p.total_amount - p.refunded_amount) FROM payments p WHERE p.contract_id = c.id AND p.deleted_at IS NULL AND p.created_at < $2), 0) AS debit_all,
              coalesce((SELECT sum(s.amount) FROM contract_settlements s WHERE s.contract_id = c.id AND s.paid_on <= $4), 0) AS credit_all
         FROM contracts c
        ORDER BY coalesce(c.organization, c.contract_number)`,
      [range.from, range.to, from, to],
    );
    return rows
      .filter((r) => r.active || r.n > 0 || Number(r.paid) > 0)
      .map((r) => ({
        contract: { id: r.id, contractNumber: r.number, organization: r.org ?? r.number, isActive: r.active },
        servicesTotal: roundMoney(Number(r.services)),
        paid: roundMoney(Number(r.paid)),
        closing: roundMoney(Number(r.debit_all) - Number(r.credit_all)),
        paymentsCount: r.n,
      }));
  }
}
