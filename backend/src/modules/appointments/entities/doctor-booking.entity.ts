import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';

/** How a doctor is booked. No row = the doctor works by the live queue only. Hours come from `doctors.work_schedule`. */
@Entity('doctor_booking_settings')
export class DoctorBookingSettings {
  @BranchColumn()
  branchId: string;

  @PrimaryColumn('uuid')
  doctorId: string;

  @Column({ default: false })
  enabled: boolean;

  /** Patients may book this doctor themselves in the Telegram bot. */
  @Column({ default: false })
  online: boolean;

  @Column({ type: 'smallint', default: 20 })
  slotMinutes: number;

  /** "HH:mm"; both or none. */
  @Column({ type: 'varchar', length: 5, nullable: true })
  breakStart: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  breakEnd: string | null;

  /** How many days ahead can be booked. */
  @Column({ type: 'smallint', default: 30 })
  horizonDays: number;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

/** One day that differs from the weekly schedule: no hours = day off. */
@Entity('doctor_schedule_exceptions')
export class DoctorScheduleException {
  @BranchColumn()
  branchId: string;

  @PrimaryColumn('uuid')
  doctorId: string;

  @PrimaryColumn({ type: 'date' })
  day: string;

  @Column({ type: 'varchar', length: 5, nullable: true })
  startTime: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  endTime: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note: string | null;
}
