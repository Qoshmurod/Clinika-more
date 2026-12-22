import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { Patient } from '../../patients/entities/patient.entity';
import { QueueTicket } from '../../queues/entities/queue-ticket.entity';
import { User } from '../../users/entities/user.entity';

/** A lab / diagnostics result file (PDF or photo of the printout) given to a patient. */
@Entity('lab_results')
@Index('idx_lab_results_patient_created', ['patientId', 'createdAt'])
@Index('idx_lab_results_ticket', ['queueTicketId'])
export class LabResult {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @BranchColumn()
  branchId: string;

  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient;

  /** The visit the sample was taken at; null for a result brought from elsewhere. */
  @Column({ type: 'uuid', nullable: true })
  queueTicketId: string | null;

  @ManyToOne(() => QueueTicket, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'queue_ticket_id' })
  queueTicket?: QueueTicket | null;

  @Column({ length: 200 })
  title: string;

  /** Shown to the patient together with the file. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ length: 200 })
  fileName: string;

  @Column({ length: 100 })
  fileMime: string;

  @Column({ type: 'int' })
  fileSize: number;

  /** Loaded only for downloads. */
  @Column({ type: 'bytea', select: false })
  fileData?: Buffer;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  /** Printed under the QR code; the public page /verify-result/<code> confirms the file came from the clinic. */
  @Index('uq_lab_results_verify_code', { unique: true })
  @Column({ length: 16 })
  verifyCode: string;

  /** Handed out (print, download, bot) only once its visit is paid. False for results stored before this rule existed. */
  @Column({ default: true })
  requiresPayment: boolean;

  /** When the patient (bot, verification page) may see it; null = waiting for the lab head's approval. */
  @Column({ type: 'timestamptz', nullable: true })
  releasedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  releasedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'released_by_id' })
  releasedBy?: User | null;

  /** Set when the file was generated from an approved structured report (it already carries the QR code). */
  @Column({ type: 'uuid', nullable: true })
  labReportId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
