import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { User } from '../../users/entities/user.entity';
import { LabReport } from './lab-report.entity';

const nullableNumber = { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) };

/** S / I / R as read by the laboratory; the application holds no breakpoints. */
export const SENSITIVITY_CATEGORIES = ['S', 'I', 'R'] as const;
export type SensitivityCategory = (typeof SENSITIVITY_CATEGORIES)[number];

/** Microorganisms the laboratory reports. Names are unique regardless of case. */
@Entity('lab_organisms')
export class LabOrganism {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 200 })
  name: string;

  @Column({ default: true })
  isActive: boolean;

  /** Isolating it makes a positive finding; marked by the laboratory. */
  @Column({ default: false })
  isReportable: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  /** Antibiotics offered when this microorganism is found. */
  @OneToMany(() => LabOrganismAntibiotic, (a) => a.organism)
  panel?: LabOrganismAntibiotic[];
}

@Entity('lab_antibiotics')
export class LabAntibiotic {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 200 })
  name: string;

  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

@Entity('lab_organism_antibiotics')
export class LabOrganismAntibiotic {
  @PrimaryColumn('uuid')
  organismId: string;

  @ManyToOne(() => LabOrganism, (o) => o.panel, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organism_id' })
  organism?: LabOrganism;

  @PrimaryColumn('uuid')
  antibioticId: string;

  @ManyToOne(() => LabAntibiotic, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'antibiotic_id' })
  antibiotic?: LabAntibiotic;

  @Column({ type: 'smallint' })
  position: number;
}

/** A microorganism found in the sample of a report. The name is a snapshot. */
@Entity('lab_report_isolates')
export class LabReportIsolate {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_lab_report_isolates_report')
  @Column('uuid')
  reportId: string;

  @ManyToOne(() => LabReport, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'report_id' })
  report?: LabReport;

  @Column({ type: 'smallint' })
  position: number;

  @Index('idx_lab_report_isolates_organism')
  @Column('uuid')
  organismId: string;

  @ManyToOne(() => LabOrganism, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'organism_id' })
  organism?: LabOrganism;

  @Column({ length: 200 })
  organismName: string;

  /** As the laboratory writes it, e.g. a count per ml or "abundant growth". */
  @Column({ type: 'varchar', length: 60, nullable: true })
  quantity: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note: string | null;

  @OneToMany(() => LabIsolateSensitivity, (s) => s.isolate)
  sensitivities?: LabIsolateSensitivity[];
}

@Entity('lab_isolate_sensitivities')
@Check('chk_lab_isolate_sensitivities_category', `"category" IS NULL OR "category" IN ('S', 'I', 'R')`)
export class LabIsolateSensitivity {
  @BranchColumn()
  branchId: string;

  @PrimaryColumn('uuid')
  isolateId: string;

  @ManyToOne(() => LabReportIsolate, (i) => i.sensitivities, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'isolate_id' })
  isolate?: LabReportIsolate;

  @Index('idx_lab_isolate_sensitivities_antibiotic')
  @PrimaryColumn('uuid')
  antibioticId: string;

  @ManyToOne(() => LabAntibiotic, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'antibiotic_id' })
  antibiotic?: LabAntibiotic;

  @Column({ type: 'smallint' })
  position: number;

  @Column({ length: 200 })
  antibioticName: string;

  /** Disk diffusion: diameter of the inhibition zone. */
  @Column({ type: 'numeric', precision: 4, scale: 1, nullable: true, transformer: nullableNumber })
  zoneMm: number | null;

  /** Minimum inhibitory concentration as read, e.g. "<=0.5". */
  @Column({ type: 'varchar', length: 20, nullable: true })
  mic: string | null;

  @Column({ type: 'varchar', length: 1, nullable: true })
  category: SensitivityCategory | null;
}

/** A preliminary result as issued. For the staff only: the patient's bot gets the final result. */
@Entity('lab_report_preliminaries')
@Index('idx_lab_report_preliminaries_report', ['reportId', 'issuedAt'])
export class LabReportPreliminary {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  reportId: string;

  @ManyToOne(() => LabReport, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'report_id' })
  report?: LabReport;

  @Column({ type: 'timestamptz' })
  issuedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  submittedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'submitted_by_id' })
  submittedBy?: User | null;

  @Column({ type: 'uuid', nullable: true })
  approvedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'approved_by_id' })
  approvedBy?: User | null;

  @Column({ type: 'bytea', select: false })
  pdf?: Buffer;
}
