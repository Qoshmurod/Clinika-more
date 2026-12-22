import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { LabResult } from '../../lab-results/entities/lab-result.entity';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { Patient } from '../../patients/entities/patient.entity';
import { QueueTicket } from '../../queues/entities/queue-ticket.entity';
import { User } from '../../users/entities/user.entity';
import type { LabSampleObject } from '../../sampling-acts/entities/lab-sample-object.entity';
import type { SamplingAct } from '../../sampling-acts/entities/sampling-act.entity';
import { SampleStatus, SAMPLE_STATUSES } from '../domain/sample-rules';

/**
 * One physical sample (tube, swab, water bottle...) with a printed barcode label. Status times give the
 * turnaround: received → in analysis → ready (or rejected). It comes either from a patient or from a site (sampling act).
 */
@Entity('lab_samples')
@Check('chk_lab_samples_status', `"status" IN (${SAMPLE_STATUSES.map((s) => `'${s}'`).join(', ')})`)
@Check('chk_lab_samples_source', '("patient_id" IS NULL) <> ("sampling_act_id" IS NULL)')
@Index('idx_lab_samples_status_received', ['status', 'receivedAt'])
@Index('idx_lab_samples_received', ['receivedAt'])
@Index('idx_lab_samples_patient', ['patientId'])
@Index('idx_lab_samples_ticket', ['queueTicketId'])
export class LabSample {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @BranchColumn()
  branchId: string;

  /** Printed on the label, e.g. N2612190001 (day + daily sequence). */
  @Index('uq_lab_samples_barcode', { unique: true })
  @Column({ length: 20 })
  barcode: string;

  @Column({ type: 'uuid', nullable: true })
  patientId: string | null;

  @ManyToOne(() => Patient, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient | null;

  @Index('idx_lab_samples_act')
  @Column({ type: 'uuid', nullable: true })
  samplingActId: string | null;

  @ManyToOne('SamplingAct', 'samples', { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'sampling_act_id' })
  samplingAct?: SamplingAct | null;

  /** What was sampled; only for a sample of a sampling act. */
  @OneToOne('LabSampleObject', 'sample')
  object?: LabSampleObject | null;

  /** The visit the sample was taken at; null for a sample brought in without a visit. */
  @Column({ type: 'uuid', nullable: true })
  queueTicketId: string | null;

  @ManyToOne(() => QueueTicket, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'queue_ticket_id' })
  queueTicket?: QueueTicket | null;

  /** Free text: "Qon", "Siydik", "Ichimlik suvi", "Surtma"... */
  @Column({ length: 100 })
  sampleType: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ type: 'varchar', length: 15 })
  status: SampleStatus;

  @Column({ type: 'timestamptz' })
  receivedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  receivedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'received_by_id' })
  receivedBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  analysisStartedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  analysisStartedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'analysis_started_by_id' })
  analysisStartedBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  readyAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  readyById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'ready_by_id' })
  readyBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  rejectedAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  rejectReason: string | null;

  /** Set on the new sample taken after this one's rejection was sent to the patient (the rejection log links them). */
  @Index('idx_lab_samples_replaces')
  @Column({ type: 'uuid', nullable: true })
  replacesSampleId: string | null;

  @ManyToOne(() => LabSample, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'replaces_sample_id' })
  replacesSample?: LabSample | null;

  /** When the "please give a new sample" message reached the patient's Telegram (null: not sent / no linked chat). */
  @Column({ type: 'timestamptz', nullable: true })
  rejectionNotifiedAt: Date | null;

  /** The result file that made this sample ready (set automatically when a result is uploaded to the same visit). */
  @Column({ type: 'uuid', nullable: true })
  labResultId: string | null;

  @ManyToOne('LabResult', { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'lab_result_id' })
  labResult?: LabResult | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
