import { Column, Entity, PrimaryColumn } from 'typeorm';

/** One row per year; incremented with `INSERT … ON CONFLICT DO UPDATE … RETURNING` (row lock → no duplicate numbers). */
@Entity('patient_contract_counters')
export class PatientContractCounter {
  @PrimaryColumn({ type: 'int' })
  year: number;

  @Column({ type: 'int', default: 0 })
  lastNumber: number;
}
