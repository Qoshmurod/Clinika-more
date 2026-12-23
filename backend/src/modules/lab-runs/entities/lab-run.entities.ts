import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { Equipment } from '../../equipment/entities/equipment.entity';
import { LabReport } from '../../lab-reports/entities/lab-report.entity';
import { LabTest } from '../../lab-reports/entities/lab-test.entity';
import { LabSample } from '../../lab-samples/entities/lab-sample.entity';
import { Reagent } from '../../reagents/entities/reagent.entity';
import { User } from '../../users/entities/user.entity';
import type { RunProblem, RunRules, WellOutcome } from '../domain/run-rules';

export const RUN_STATUSES = ['DRAFT', 'COMPLETED', 'CANCELLED'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/** Why the answer of a sample is not in a patient report. */
export const TRANSFER_SKIPS = ['REPEAT', 'SITE', 'HAS_VALUE', 'REPORT_CLOSED'] as const;
export type TransferSkip = (typeof TRANSFER_SKIPS)[number];

/** A kit as the laboratory uses it for one indicator: controls, cut-off and answers, copied from the kit instruction. */
@Entity('lab_assays')
export class LabAssay {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 200 })
  name: string;

  @Index('idx_lab_assays_test')
  @Column('uuid')
  testId: string;

  @ManyToOne(() => LabTest, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'test_id' })
  test?: LabTest;

  /** The kit in the warehouse: its batches are offered when a run is entered. */
  @Column({ type: 'uuid', nullable: true })
  reagentId: string | null;

  @ManyToOne(() => Reagent, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'reagent_id' })
  reagent?: Reagent | null;

  /** The instruction the numbers were taken from. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  instruction: string | null;

  @Column({ type: 'jsonb' })
  rules: RunRules;

  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

/** One plate or amplification run. The rules are a copy: later changes of the assay do not touch a completed run. */
@Entity('lab_runs')
@Check('chk_lab_runs_status', `"status" IN ('DRAFT', 'COMPLETED', 'CANCELLED')`)
@Check('chk_lab_runs_valid', `("status" = 'DRAFT') = ("is_valid" IS NULL)`)
@Index('idx_lab_runs_day', ['day'])
@Index('idx_lab_runs_assay', ['assayId'])
export class LabRun {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('uq_lab_runs_number', { unique: true })
  @Column({ length: 20 })
  runNumber: string;

  @Column('uuid')
  assayId: string;

  @ManyToOne(() => LabAssay, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'assay_id' })
  assay?: LabAssay;

  @Column({ length: 200 })
  assayName: string;

  @Column('uuid')
  testId: string;

  @Column({ length: 200 })
  testName: string;

  @Column({ type: 'jsonb' })
  rules: RunRules;

  @Column({ type: 'date' })
  day: string;

  @Column({ type: 'varchar', length: 60, nullable: true })
  kitLot: string | null;

  @Column({ type: 'date', nullable: true })
  kitExpiresOn: string | null;

  @Column({ type: 'uuid', nullable: true })
  equipmentId: string | null;

  @ManyToOne(() => Equipment, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'equipment_id' })
  equipment?: Equipment | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ type: 'varchar', length: 10, default: 'DRAFT' })
  status: RunStatus;

  /** Set on completion: the controls were in order. */
  @Column({ type: 'boolean', nullable: true })
  isValid: boolean | null;

  @Column({ type: 'numeric', precision: 12, scale: 4, nullable: true, transformer: numericTransformer })
  cutoff: number | null;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  problems: RunProblem[];

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  completedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'completed_by_id' })
  completedBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  cancelledById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'cancelled_by_id' })
  cancelledBy?: User | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  cancelReason: string | null;

  @OneToMany(() => LabRunWell, (w) => w.run)
  wells?: LabRunWell[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('lab_run_wells')
@Unique('uq_lab_run_wells_position', ['runId', 'position'])
@Unique('uq_lab_run_wells_sample', ['runId', 'sampleId'])
@Check('chk_lab_run_wells_content', '("control_code" IS NULL) <> ("sample_id" IS NULL)')
@Check('chk_lab_run_wells_no_signal', 'NOT "no_signal" OR "value" IS NULL')
export class LabRunWell {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  runId: string;

  @ManyToOne(() => LabRun, (r) => r.wells, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'run_id' })
  run?: LabRun;

  /** Plate position, A1 to H12. */
  @Column({ length: 3 })
  position: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  controlCode: string | null;

  @Index('idx_lab_run_wells_sample')
  @Column({ type: 'uuid', nullable: true })
  sampleId: string | null;

  @ManyToOne(() => LabSample, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'sample_id' })
  sample?: LabSample | null;

  /** Optical density or Ct. */
  @Column({ type: 'numeric', precision: 12, scale: 4, nullable: true, transformer: numericTransformer })
  value: number | null;

  @Column({ default: false })
  noSignal: boolean;

  /** PCR: Ct of the internal control. */
  @Column({ type: 'numeric', precision: 12, scale: 4, nullable: true, transformer: numericTransformer })
  internalControl: number | null;

  /** ELISA: density / cut-off. */
  @Column({ type: 'numeric', precision: 12, scale: 3, nullable: true, transformer: numericTransformer })
  ratio: number | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  outcome: WellOutcome | null;

  /** The report the answer went to. */
  @Index('idx_lab_run_wells_report')
  @Column({ type: 'uuid', nullable: true })
  reportId: string | null;

  @ManyToOne(() => LabReport, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'report_id' })
  report?: LabReport | null;

  @Column({ type: 'varchar', length: 15, nullable: true })
  transferSkip: TransferSkip | null;
}
