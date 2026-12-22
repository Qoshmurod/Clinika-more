import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { LabTestRange } from './lab-test-range.entity';

export const LAB_RESULT_TYPES = ['NUMBER', 'TEXT', 'OPTION'] as const;
export type LabResultType = (typeof LAB_RESULT_TYPES)[number];

/** One analyte / indicator (haemoglobin, E. coli, nitrates...) with its unit and how its value is entered. */
@Entity('lab_tests')
export class LabTest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Short code shown in tables (HGB, WBC...). Unique, case-insensitive. */
  @Column({ length: 30 })
  code: string;

  @Column({ length: 200 })
  name: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  unit: string | null;

  /** NUMBER: a measured value; TEXT: free text; OPTION: one of `options` (e.g. Manfiy / Musbat). */
  @Column({ type: 'varchar', length: 10, default: 'NUMBER' })
  resultType: LabResultType;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  options: string[];

  /** Digits after the decimal point on the printed result. */
  @Column({ type: 'smallint', default: 1 })
  decimals: number;

  @Column({ type: 'varchar', length: 200, nullable: true })
  method: string | null;

  @Column({ type: 'int', default: 0 })
  sortOrder: number;

  @Column({ default: true })
  isActive: boolean;

  @OneToMany(() => LabTestRange, (r) => r.test)
  ranges?: LabTestRange[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
