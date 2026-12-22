import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { formatContractNumber } from './domain/contract-rules';

/** Allocates `IS-YYYY/NNNN`; the upsert row-locks the year counter until the caller's transaction commits. */
@Injectable()
export class ContractNumberService {
  async next(manager: EntityManager, year: number): Promise<string> {
    const rows: { last_number: number }[] = await manager.query(
      `INSERT INTO patient_contract_counters (year, last_number)
       VALUES ($1, 1)
       ON CONFLICT (year)
       DO UPDATE SET last_number = patient_contract_counters.last_number + 1
       RETURNING last_number`,
      [year],
    );
    return formatContractNumber(year, Number(rows[0].last_number));
  }
}
