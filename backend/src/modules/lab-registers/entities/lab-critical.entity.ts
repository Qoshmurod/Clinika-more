import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { LabReport } from '../../lab-reports/entities/lab-report.entity';
import { Patient } from '../../patients/entities/patient.entity';
import { User } from '../../users/entities/user.entity';
import type { CriticalItem } from '../domain/critical';

/** Critical values of one report. Never deleted: a corrected value withdraws it, so what was reported stays visible. */
@Entity('lab_critical_alerts')
export class LabCriticalAlert {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('uq_lab_critical_alerts_report', { unique: true })
  @Column({ type: 'uuid', nullable: true })
  labReportId: string | null;

  @ManyToOne(() => LabReport, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'lab_report_id' })
  labReport?: LabReport | null;

  @Index('idx_lab_critical_alerts_patient')
  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient;

  @Column({ length: 255 })
  title: string;

  @Column({ type: 'jsonb' })
  items: CriticalItem[];

  @Index('idx_lab_critical_alerts_raised')
  @Column({ type: 'timestamptz' })
  raisedAt: Date;

  /** Last time a new critical value appeared: acknowledgements before it are out of date. */
  @Column({ type: 'timestamptz' })
  changedAt: Date;

  /** Who entered the values last. */
  @Column({ type: 'uuid', nullable: true })
  enteredById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'entered_by_id' })
  enteredBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  withdrawnAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  withdrawReason: string | null;
}

export const CRITICAL_EVENTS = ['TELEGRAM', 'INFORMED', 'ACKNOWLEDGED'] as const;
export type CriticalEventKind = (typeof CRITICAL_EVENTS)[number];

/** What was done about an alert: the staff Telegram message went out, a person was told, a responsible person took it over. */
@Entity('lab_critical_events')
export class LabCriticalEvent {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_lab_critical_events_alert')
  @Column('uuid')
  alertId: string;

  @ManyToOne(() => LabCriticalAlert, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'alert_id' })
  alert?: LabCriticalAlert;

  @Column({ type: 'varchar', length: 20 })
  kind: CriticalEventKind;

  /** INFORMED: who was told, as written by the staff. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  recipient: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  channel: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  /** When it happened; an INFORMED event may be written down later. */
  @Column({ type: 'timestamptz' })
  happenedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
