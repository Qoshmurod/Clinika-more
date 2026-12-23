import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { LabTestRange } from './lab-test-range.entity';

const nullableNumber = { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) };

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

  /** TEXT / OPTION: answers the laboratory counts as positive. Empty: this test never makes a finding. */
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  positiveAnswers: string[];

  /** Digits after the decimal point on the printed result. */
  @Column({ type: 'smallint', default: 1 })
  decimals: number;

  /** NUMBER: warn when the value differs from the patient's previous one by more than this share of it, %. */
  @Column({ type: 'numeric', precision: 7, scale: 2, nullable: true, transformer: nullableNumber })
  deltaPercent: number | null;

  /** NUMBER: the same as a difference in the unit of the test. */
  @Column({ type: 'numeric', precision: 14, scale: 4, nullable: true, transformer: nullableNumber })
  deltaAbsolute: number | null;

  /** A previous result older than this many days gives no warning. Empty: any age. */
  @Column({ type: 'int', nullable: true })
  deltaDays: number | null;

  /** TEXT / OPTION: warn when the answer is not the same as the previous one. */
  @Column({ default: false })
  deltaAnswer: boolean;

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
