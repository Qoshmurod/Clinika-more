import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import type { LabReportStatus } from '../../lab-reports/entities/lab-report.entity';
import { User } from '../../users/entities/user.entity';

/** What is taught and how it is certified. Pass mark, validity and certificate wording are set by the organization. */
@Entity('hygiene_programs')
@Check('chk_hygiene_programs_values', '"hours" > 0 AND "pass_percent" BETWEEN 1 AND 100 AND "validity_months" > 0')
export class HygieneProgram {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Unique regardless of case (`uq_hygiene_programs_name`). */
  @Column({ length: 200 })
  name: string;

  /** Who it is for: "Umumiy ovqatlanish xodimlari". */
  @Column({ type: 'varchar', length: 500, nullable: true })
  audience: string | null;

  @Column({ type: 'smallint', nullable: true })
  hours: number | null;

  /** null = the trainer decides who passed. */
  @Column({ type: 'smallint', nullable: true })
  passPercent: number | null;

  /** null = the certificate has no end date. */
  @Column({ type: 'smallint', nullable: true })
  validityMonths: number | null;

  /** Certificates cannot be issued until the organization has entered the title of its form. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  certificateTitle: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  certificateText: string | null;

  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

/** One training of a group of people. Program details are copies: a later edit does not change a group. */
@Entity('hygiene_groups')
@Check('chk_hygiene_groups_dates', '"ends_on" >= "starts_on"')
@Check('chk_hygiene_groups_status', `"status" IN ('DRAFT', 'SUBMITTED', 'APPROVED')`)
@Index('idx_hygiene_groups_starts', ['startsOn'])
export class HygieneGroup {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('uq_hygiene_groups_number', { unique: true })
  @Column({ length: 20 })
  groupNumber: string;

  @Index('idx_hygiene_groups_program')
  @Column('uuid')
  programId: string;

  @ManyToOne(() => HygieneProgram, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'program_id' })
  program?: HygieneProgram;

  @Column({ length: 200 })
  programName: string;

  @Column({ type: 'smallint', nullable: true })
  hours: number | null;

  @Column({ type: 'smallint', nullable: true })
  passPercent: number | null;

  @Index('idx_hygiene_groups_contract')
  @Column({ type: 'uuid', nullable: true })
  contractId: string | null;

  /** Where the participants work; null = people who came on their own. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  organization: string | null;

  @Column({ length: 150 })
  trainerName: string;

  @Column({ type: 'date' })
  startsOn: string;

  @Column({ type: 'date' })
  endsOn: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  note: string | null;

  @Column({ type: 'varchar', length: 10, default: 'DRAFT' })
  status: LabReportStatus;

  /** The certificate form as it was at approval. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  certificateTitle: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  certificateText: string | null;

  @OneToMany(() => HygieneParticipant, (p) => p.group)
  participants?: HygieneParticipant[];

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

  @Column({ type: 'varchar', length: 500, nullable: true })
  returnReason: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('hygiene_participants')
@Check('chk_hygiene_participants_score', '("correct" IS NULL) = ("total" IS NULL) AND "correct" BETWEEN 0 AND "total" AND "total" > 0')
@Check('chk_hygiene_participants_certificate', '("certificate_number" IS NULL) = ("issued_on" IS NULL)')
export class HygieneParticipant {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_hygiene_participants_group')
  @Column('uuid')
  groupId: string;

  @ManyToOne(() => HygieneGroup, (g) => g.participants, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'group_id' })
  group?: HygieneGroup;

  @Column({ type: 'smallint' })
  position: number;

  @Column({ length: 200 })
  fullName: string;

  @Column({ type: 'date', nullable: true })
  birthDate: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  job: string | null;

  @Column({ default: true })
  attended: boolean;

  /** Test score: right answers out of all questions. */
  @Column({ type: 'smallint', nullable: true })
  correct: number | null;

  @Column({ type: 'smallint', nullable: true })
  total: number | null;

  /** null = not decided yet. */
  @Column({ type: 'boolean', nullable: true })
  passed: boolean | null;

  @Index('uq_hygiene_participants_certificate', { unique: true })
  @Column({ type: 'varchar', length: 20, nullable: true })
  certificateNumber: string | null;

  @Column({ type: 'date', nullable: true })
  issuedOn: string | null;

  @Index('idx_hygiene_participants_valid')
  @Column({ type: 'date', nullable: true })
  validUntil: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  revokedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'revoked_by_id' })
  revokedBy?: User | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  revokeReason: string | null;
}
