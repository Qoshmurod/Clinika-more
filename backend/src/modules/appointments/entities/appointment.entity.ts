import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { Patient } from '../../patients/entities/patient.entity';
import { MedicalService } from '../../services/entities/service.entity';
import { User } from '../../users/entities/user.entity';

export const APPOINTMENT_STATUSES = ['BOOKED', 'ARRIVED', 'NO_SHOW', 'CANCELLED'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
export type AppointmentSource = 'RECEPTION' | 'TELEGRAM';

/**
 * A visit booked for a doctor's time. It becomes a queue ticket when the patient comes and pays (checkout), so the
 * queue and its numbers stay as they are. Two BOOKED visits of one doctor cannot overlap: the exclusion constraint
 * `ex_appointments_doctor_time` (migration) guards it, also against two registrars pressing "save" together.
 */
@Entity('appointments')
@Index('idx_appointments_starts', ['startsAt'])
@Index('idx_appointments_patient', ['patientId'])
@Index('idx_appointments_payment', ['paymentId'])
export class Appointment {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  doctorId: string;

  @ManyToOne(() => Doctor, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'doctor_id' })
  doctor?: Doctor;

  @Column({ type: 'uuid', nullable: true })
  serviceId: string | null;

  @ManyToOne(() => MedicalService, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'service_id' })
  service?: MedicalService | null;

  /** Empty for a caller who is not registered yet; filled at checkout. */
  @Column({ type: 'uuid', nullable: true })
  patientId: string | null;

  @ManyToOne(() => Patient, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient | null;

  @Column({ length: 200 })
  contactName: string;

  @Column({ length: 32 })
  contactPhone: string;

  @Column({ type: 'timestamptz' })
  startsAt: Date;

  @Column({ type: 'timestamptz' })
  endsAt: Date;

  @Column({ type: 'varchar', length: 12, default: 'BOOKED' })
  status: AppointmentStatus;

  @Column({ type: 'varchar', length: 12, default: 'RECEPTION' })
  source: AppointmentSource;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  cancelReason: string | null;

  /** The patient pressed "I will come" under a reminder. */
  @Column({ type: 'timestamptz', nullable: true })
  confirmedAt: Date | null;

  /** Checkout of this visit; its ticket is found by payment + doctor. */
  @Column({ type: 'uuid', nullable: true })
  paymentId: string | null;

  /** Empty for a booking made by the patient in Telegram. */
  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
