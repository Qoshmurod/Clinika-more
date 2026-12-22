import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { Equipment } from '../../equipment/entities/equipment.entity';
import { MedicalService } from '../../services/entities/service.entity';
import { User } from '../../users/entities/user.entity';

const bigintNumber = { to: (v: number) => v, from: (v: string | number) => Number(v) };

/** Which analyzer runs a service, and how many analyzer runs one such test takes (a panel can take several). */
@Entity('service_analyzers')
@Unique('uq_service_analyzers', ['serviceId', 'equipmentId'])
@Check('chk_service_analyzers_runs', '"runs" BETWEEN 1 AND 100')
export class ServiceAnalyzer {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_service_analyzers_service')
  @Column('uuid')
  serviceId: string;

  @ManyToOne(() => MedicalService, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'service_id' })
  service?: MedicalService;

  @Index('idx_service_analyzers_equipment')
  @Column('uuid')
  equipmentId: string;

  @ManyToOne(() => Equipment, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'equipment_id' })
  equipment?: Equipment;

  @Column({ type: 'smallint', default: 1 })
  runs: number;
}

/** One analyzer's counter for one day, written by the laborant at the end of the day. */
@Entity('analyzer_counts')
@Unique('uq_analyzer_counts_day', ['equipmentId', 'day'])
@Check('chk_analyzer_counts_values', '"reading_start" >= 0 AND "reading_end" >= "reading_start" AND "qc_runs" >= 0 AND "repeat_runs" >= 0')
@Index('idx_analyzer_counts_day', ['day'])
export class AnalyzerCount {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  equipmentId: string;

  @ManyToOne(() => Equipment, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'equipment_id' })
  equipment?: Equipment;

  @Column({ type: 'date' })
  day: string;

  @Column({ type: 'bigint', transformer: bigintNumber })
  readingStart: number;

  @Column({ type: 'bigint', transformer: bigintNumber })
  readingEnd: number;

  /** Control samples and calibrations (expected, not paid). */
  @Column({ type: 'int', default: 0 })
  qcRuns: number;

  /** Repeated measurements of a registered test. */
  @Column({ type: 'int', default: 0 })
  repeatRuns: number;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ type: 'uuid', nullable: true })
  enteredById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'entered_by_id' })
  enteredBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  /** Last correction (old values are in the audit log). */
  @Column({ type: 'timestamptz', nullable: true })
  correctedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  correctedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'corrected_by_id' })
  correctedBy?: User | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  correctionReason: string | null;
}
