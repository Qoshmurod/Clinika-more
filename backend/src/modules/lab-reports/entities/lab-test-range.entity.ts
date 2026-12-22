import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Gender } from '../../../common/constants/enums';
import { LabTest } from './lab-test.entity';

const nullableNumber = { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) };

/** A reference range of a test for a sex and age band (null = any). The most specific matching range applies. */
@Entity('lab_test_ranges')
@Index('idx_lab_test_ranges_test', ['testId'])
export class LabTestRange {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  testId: string;

  @ManyToOne(() => LabTest, (t) => t.ranges, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'test_id' })
  test?: LabTest;

  @Column({ type: 'varchar', length: 6, nullable: true })
  gender: Gender | null;

  /** Age band in months, from inclusive, to exclusive; null = open. */
  @Column({ type: 'int', nullable: true })
  ageFromMonths: number | null;

  @Column({ type: 'int', nullable: true })
  ageToMonths: number | null;

  @Column({ type: 'numeric', precision: 14, scale: 4, nullable: true, transformer: nullableNumber })
  low: number | null;

  @Column({ type: 'numeric', precision: 14, scale: 4, nullable: true, transformer: nullableNumber })
  high: number | null;

  /** Values beyond these are marked critical (LL / HH). */
  @Column({ type: 'numeric', precision: 14, scale: 4, nullable: true, transformer: nullableNumber })
  criticalLow: number | null;

  @Column({ type: 'numeric', precision: 14, scale: 4, nullable: true, transformer: nullableNumber })
  criticalHigh: number | null;

  /** For TEXT / OPTION tests: the normal answer ("Manfiy", "Topilmadi"); anything else is marked abnormal. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  normalText: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  label: string | null;
}
