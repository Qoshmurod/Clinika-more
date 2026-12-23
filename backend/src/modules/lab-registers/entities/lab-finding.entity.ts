import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { LabReport } from '../../lab-reports/entities/lab-report.entity';
import { LabSample } from '../../lab-samples/entities/lab-sample.entity';
import { Patient } from '../../patients/entities/patient.entity';
import { TestProtocol } from '../../test-protocols/entities/test-protocol.entity';
import { User } from '../../users/entities/user.entity';
import type { FindingItem } from '../domain/findings';

/**
 * A positive patient result, or a site sample that does not meet its requirement. One per report or protocol: a new
 * approval updates it, a revoked result withdraws it. It is never deleted, so what was reported to whom stays visible.
 */
@Entity('lab_findings')
@Check('chk_lab_findings_subject', '("patient_id" IS NULL) <> ("sample_id" IS NULL)')
@Check('chk_lab_findings_not_required', '("not_required_at" IS NULL) = ("not_required_reason" IS NULL)')
export class LabFinding {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('uq_lab_findings_report', { unique: true })
  @Column({ type: 'uuid', nullable: true })
  labReportId: string | null;

  @ManyToOne(() => LabReport, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'lab_report_id' })
  labReport?: LabReport | null;

  @Index('uq_lab_findings_protocol', { unique: true })
  @Column({ type: 'uuid', nullable: true })
  testProtocolId: string | null;

  @ManyToOne(() => TestProtocol, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'test_protocol_id' })
  testProtocol?: TestProtocol | null;

  @Index('idx_lab_findings_patient')
  @Column({ type: 'uuid', nullable: true })
  patientId: string | null;

  @ManyToOne(() => Patient, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient | null;

  @Index('idx_lab_findings_sample')
  @Column({ type: 'uuid', nullable: true })
  sampleId: string | null;

  @ManyToOne(() => LabSample, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'sample_id' })
  sample?: LabSample | null;

  /** Title of the report, or the protocol number. */
  @Column({ length: 255 })
  title: string;

  @Column({ type: 'jsonb' })
  items: FindingItem[];

  /** Known only from a preliminary result so far. */
  @Column({ default: false })
  isPreliminary: boolean;

  @Index('idx_lab_findings_found')
  @Column({ type: 'timestamptz' })
  foundAt: Date;

  /** Last time `items` changed: notifications recorded before it are out of date. */
  @Column({ type: 'timestamptz' })
  changedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  notRequiredAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  notRequiredById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'not_required_by_id' })
  notRequiredBy?: User | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notRequiredReason: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  withdrawnAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  withdrawReason: string | null;
}

/** Who was told about a finding. Recipient, way and number are free text: the application prescribes no form or deadline. */
@Entity('lab_finding_notifications')
export class LabFindingNotification {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_lab_finding_notifications_finding')
  @Column('uuid')
  findingId: string;

  @ManyToOne(() => LabFinding, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'finding_id' })
  finding?: LabFinding;

  @Column({ length: 200 })
  recipient: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  channel: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  reference: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ type: 'timestamptz' })
  notifiedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
