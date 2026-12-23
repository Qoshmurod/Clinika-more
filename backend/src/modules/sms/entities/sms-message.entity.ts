import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { Appointment } from '../../appointments/entities/appointment.entity';
import { LabResult } from '../../lab-results/entities/lab-result.entity';
import { Patient } from '../../patients/entities/patient.entity';

export type SmsKind = 'RESULT_READY' | 'APPOINTMENT_REMINDER';
/** SENT = the provider took it; DELIVERED = the phone received it. A SENDING row is never sent again. */
export type SmsStatus = 'QUEUED' | 'SENDING' | 'SENT' | 'DELIVERED' | 'FAILED' | 'CANCELLED';

/** One outgoing SMS. The phone and the text are filled in when it is sent, from the data of that moment. */
@Entity('sms_messages')
@Index('idx_sms_messages_open', ['status', 'sendAfter'], { where: `"status" IN ('QUEUED', 'SENDING', 'SENT')` })
@Index('idx_sms_messages_patient', ['patientId'])
@Index('idx_sms_messages_lab_result', ['labResultId'])
@Index('idx_sms_messages_appointment', ['appointmentId'])
@Index('idx_sms_messages_created', ['createdAt'])
export class SmsMessage {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 30 })
  kind: SmsKind;

  /** What the message is about: the same event never makes a second message. */
  @Index('uq_sms_messages_dedupe', { unique: true })
  @Column({ length: 100 })
  dedupeKey: string;

  @Column({ type: 'uuid', nullable: true })
  patientId: string | null;

  @ManyToOne(() => Patient, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient | null;

  @Column({ type: 'uuid', nullable: true })
  labResultId: string | null;

  @ManyToOne(() => LabResult, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'lab_result_id' })
  labResult?: LabResult | null;

  @Column({ type: 'uuid', nullable: true })
  appointmentId: string | null;

  @ManyToOne(() => Appointment, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'appointment_id' })
  appointment?: Appointment | null;

  @Column({ type: 'varchar', length: 10, default: 'QUEUED' })
  status: SmsStatus;

  @Column({ type: 'varchar', length: 15, nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  text: string | null;

  /** Went to the test phone with the provider's test text, not to the patient. */
  @Column({ default: false })
  isTest: boolean;

  @Column({ type: 'timestamptz' })
  sendAfter: Date;

  /** Not worth sending any more after this moment. */
  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'smallint', default: 0 })
  attempts: number;

  @Column({ type: 'varchar', length: 64, nullable: true })
  providerId: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  providerStatus: string | null;

  /** Why it failed or was not needed. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  error: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  checkedAt: Date | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
