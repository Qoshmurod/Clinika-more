import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import type { ResultFlag } from '../domain/reference-range';
import { LabReport } from './lab-report.entity';
import { LabResultType, LabTest } from './lab-test.entity';

const nullableNumber = { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) };

/** One analyte of a report. Name, unit and the range used are snapshots: later catalog edits do not change it. */
@Entity('lab_report_values')
@Unique('uq_lab_report_values_test', ['reportId', 'testId'])
@Index('idx_lab_report_values_test', ['testId'])
export class LabReportValue {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  reportId: string;

  @ManyToOne(() => LabReport, (r) => r.values, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'report_id' })
  report?: LabReport;

  @Column('uuid')
  testId: string;

  @ManyToOne(() => LabTest, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'test_id' })
  test?: LabTest;

  @Column({ length: 30 })
  testCode: string;

  @Column({ length: 200 })
  testName: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  unit: string | null;

  @Column({ type: 'varchar', length: 10 })
  resultType: LabResultType;

  @Column({ type: 'numeric', precision: 14, scale: 4, nullable: true, transformer: nullableNumber })
  valueNumeric: number | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  valueText: string | null;

  @Column({ type: 'numeric', precision: 14, scale: 4, nullable: true, transformer: nullableNumber })
  refLow: number | null;

  @Column({ type: 'numeric', precision: 14, scale: 4, nullable: true, transformer: nullableNumber })
  refHigh: number | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  refText: string | null;

  @Column({ type: 'varchar', length: 2, nullable: true })
  flag: ResultFlag | null;

  /** Set at approval: the answer was in the test's `positiveAnswers`. */
  @Column({ default: false })
  isPositive: boolean;

  @Column({ type: 'int', default: 0 })
  sortOrder: number;
}
