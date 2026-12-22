import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { LabTest } from '../../lab-reports/entities/lab-test.entity';
import { User } from '../../users/entities/user.entity';
import type { QcStatus, WestgardRule } from '../domain/westgard';
import { Equipment } from './equipment.entity';

/** A control material (one level of one analyte on one analyzer) with its target mean and SD. */
@Entity('qc_materials')
@Check('chk_qc_materials_sd', '"target_sd" > 0')
@Index('idx_qc_materials_equipment', ['equipmentId'])
export class QcMaterial {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  equipmentId: string | null;

  @ManyToOne(() => Equipment, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'equipment_id' })
  equipment?: Equipment | null;

  @Column({ type: 'uuid', nullable: true })
  testId: string | null;

  @ManyToOne(() => LabTest, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'test_id' })
  test?: LabTest | null;

  /** What is measured ("Glyukoza"), shown when no test is linked. */
  @Column({ length: 200 })
  analyte: string;

  /** "1-daraja", "Normal", "Patologik"... */
  @Column({ length: 50 })
  level: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  lotNumber: string | null;

  @Column({ type: 'date', nullable: true })
  expiresOn: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  unit: string | null;

  @Column({ type: 'numeric', precision: 14, scale: 4, transformer: numericTransformer })
  targetMean: number;

  @Column({ type: 'numeric', precision: 14, scale: 4, transformer: numericTransformer })
  targetSd: number;

  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

/** One measured control value with its z-score and the Westgard result. */
@Entity('qc_results')
@Check('chk_qc_results_status', `"status" IN ('OK', 'WARNING', 'REJECT')`)
@Index('idx_qc_results_material_time', ['materialId', 'measuredAt'])
export class QcResult {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  materialId: string;

  @ManyToOne(() => QcMaterial, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'material_id' })
  material?: QcMaterial;

  @Column({ type: 'timestamptz' })
  measuredAt: Date;

  @Column({ type: 'numeric', precision: 14, scale: 4, transformer: numericTransformer })
  value: number;

  @Column({ type: 'numeric', precision: 8, scale: 3, transformer: numericTransformer })
  z: number;

  @Column({ type: 'varchar', length: 10 })
  status: QcStatus;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  rules: WestgardRule[];

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  /** What was done after a rejected run (recalibration, new reagent...). */
  @Column({ type: 'varchar', length: 500, nullable: true })
  correctiveAction: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
