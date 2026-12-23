import { Check, Column, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { LabSample } from '../../lab-samples/entities/lab-sample.entity';
import { LabTest } from '../../lab-reports/entities/lab-test.entity';
import { User } from '../../users/entities/user.entity';

/** A sample sent to another laboratory, and the answer that came back. */
@Entity('lab_referrals')
@Index('idx_lab_referrals_sent', ['sentAt'])
@Index('idx_lab_referrals_open_due', ['dueOn'], { where: '"received_at" IS NULL AND "cancelled_at" IS NULL' })
@Check('chk_lab_referrals_end', '"received_at" IS NULL OR "cancelled_at" IS NULL')
@Check('chk_lab_referrals_cancel', '("cancelled_at" IS NULL) = ("cancel_reason" IS NULL)')
export class LabReferral {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('uq_lab_referrals_number', { unique: true })
  @Column({ type: 'int', generated: 'increment' })
  number: number;

  @Index('idx_lab_referrals_sample')
  @Column('uuid')
  sampleId: string;

  @ManyToOne(() => LabSample, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'sample_id' })
  sample?: LabSample;

  /** Name of the other laboratory. */
  @Column({ length: 200 })
  destination: string;

  /** What is asked for, beyond the indicators of the catalog. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  request: string | null;

  @Column({ type: 'timestamptz' })
  sentAt: Date;

  /** The answer is expected by this day. */
  @Column({ type: 'date' })
  dueOn: string;

  /** Who took it, or the number of the accompanying letter. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  carriedBy: string | null;

  /** The test was also done here (sent to confirm, for example): its reagents are deducted as usual. */
  @Column({ default: false })
  doneHere: boolean;

  @Column({ type: 'uuid', nullable: true })
  sentById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'sent_by_id' })
  sentBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  receivedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  receivedById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'received_by_id' })
  receivedBy?: User | null;

  /** The other laboratory's document. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  documentNumber: string | null;

  @Column({ type: 'date', nullable: true })
  documentDate: string | null;

  /** The rest of the sample came back too. */
  @Column({ default: false })
  sampleReturned: boolean;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  cancelReason: string | null;

  @OneToMany(() => LabReferralTest, (t) => t.referral)
  tests?: LabReferralTest[];

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}

@Entity('lab_referral_tests')
@Index('idx_lab_referral_tests_test', ['testId'])
export class LabReferralTest {
  @BranchColumn()
  branchId: string;

  @PrimaryColumn('uuid')
  referralId: string;

  @ManyToOne(() => LabReferral, (r) => r.tests, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'referral_id' })
  referral?: LabReferral;

  @PrimaryColumn('uuid')
  testId: string;

  @ManyToOne(() => LabTest, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'test_id' })
  test?: LabTest;
}
