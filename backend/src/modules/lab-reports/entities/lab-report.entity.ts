import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { LabResult } from '../../lab-results/entities/lab-result.entity';
import { Patient } from '../../patients/entities/patient.entity';
import { QueueTicket } from '../../queues/entities/queue-ticket.entity';
import { User } from '../../users/entities/user.entity';
import { LabReportValue } from './lab-report-value.entity';

export const LAB_REPORT_STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED'] as const;
export type LabReportStatus = (typeof LAB_REPORT_STATUSES)[number];

/**
 * A structured result: the laborant enters values (DRAFT), sends it for checking (SUBMITTED), the lab head approves
 * it (APPROVED). Approval renders the PDF (with the QR code) as a `lab_results` file, which the bot then delivers.
 */
@Entity('lab_reports')
@Check('chk_lab_reports_preliminary', `NOT "is_preliminary" OR "status" = 'SUBMITTED'`)
@Index('idx_lab_reports_patient', ['patientId', 'createdAt'])
@Index('idx_lab_reports_status', ['status', 'updatedAt'])
@Index('idx_lab_reports_ticket', ['queueTicketId'])
@Index('idx_lab_reports_result', ['labResultId'])
export class LabReport {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient;

  @Column({ type: 'uuid', nullable: true })
  queueTicketId: string | null;

  @ManyToOne(() => QueueTicket, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'queue_ticket_id' })
  queueTicket?: QueueTicket | null;

  @Column({ length: 200 })
  title: string;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  conclusion: string | null;

  @Column({ type: 'varchar', length: 10, default: 'DRAFT' })
  status: LabReportStatus;

  /** The document the antibiotic sensitivity (S / I / R) was read by. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  sensitivityStandard: string | null;

  /** What waits for approval is a preliminary result; the report becomes a draft again once it is issued. */
  @Column({ default: false })
  isPreliminary: boolean;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  submittedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  submittedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'submitted_by_id' })
  submittedBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  approvedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  approvedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'approved_by_id' })
  approvedBy?: User | null;

  /** Last time the lab head sent it back for correction, and why. */
  @Column({ type: 'timestamptz', nullable: true })
  returnedAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  returnReason: string | null;

  /** The generated file (set on approval). */
  @Column({ type: 'uuid', nullable: true })
  labResultId: string | null;

  @ManyToOne(() => LabResult, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'lab_result_id' })
  labResult?: LabResult | null;

  @OneToMany(() => LabReportValue, (v) => v.report)
  values?: LabReportValue[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
