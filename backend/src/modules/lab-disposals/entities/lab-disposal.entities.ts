import { Check, Column, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { Equipment } from '../../equipment/entities/equipment.entity';
import { LabSample } from '../../lab-samples/entities/lab-sample.entity';
import { User } from '../../users/entities/user.entity';
import { DISPOSAL_ITEM_KINDS } from '../domain/disposal';
import type { DisposalItemKind } from '../domain/disposal';

/** One act of making samples and cultures harmless. Never deleted: a mistake is cancelled with a reason. */
@Entity('lab_disposals')
@Index('idx_lab_disposals_disposed', ['disposedAt'])
@Check('chk_lab_disposals_cancel', '("cancelled_at" IS NULL) = ("cancel_reason" IS NULL)')
export class LabDisposal {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Entry number in the log. */
  @Index('uq_lab_disposals_number', { unique: true })
  @Column({ type: 'int', generated: 'increment' })
  number: number;

  @Column({ type: 'timestamptz' })
  disposedAt: Date;

  /** The laboratory's own words: autoclave, disinfectant... */
  @Column({ length: 200 })
  method: string;

  /** Temperature, pressure, time, concentration. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  conditions: string | null;

  @Column({ type: 'uuid', nullable: true })
  equipmentId: string | null;

  @ManyToOne(() => Equipment, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'equipment_id' })
  equipment?: Equipment | null;

  /** Who did it, when it was not the person who wrote it down. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  performedBy: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  /** The setting at the time of the entry. */
  @Column({ default: false })
  needsConfirmation: boolean;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'uuid', nullable: true })
  confirmedById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'confirmed_by_id' })
  confirmedBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  confirmedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  cancelledById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'cancelled_by_id' })
  cancelledBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  cancelReason: string | null;

  @OneToMany(() => LabDisposalItem, (i) => i.disposal)
  items?: LabDisposalItem[];
}

@Entity('lab_disposal_items')
@Index('idx_lab_disposal_items_disposal', ['disposalId'])
@Index('idx_lab_disposal_items_sample', ['sampleId'])
@Index('uq_lab_disposal_items_sample', ['sampleId'], { unique: true, where: `"kind" = 'SAMPLE' AND "active"` })
@Check('chk_lab_disposal_items_kind', `"kind" IN (${DISPOSAL_ITEM_KINDS.map((k) => `'${k}'`).join(', ')})`)
@Check('chk_lab_disposal_items_what', `CASE WHEN "kind" = 'SAMPLE' THEN "sample_id" IS NOT NULL ELSE "name" IS NOT NULL END`)
export class LabDisposalItem {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  disposalId: string;

  @ManyToOne(() => LabDisposal, (d) => d.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'disposal_id' })
  disposal?: LabDisposal;

  @Column({ type: 'smallint' })
  position: number;

  @Column({ type: 'varchar', length: 10 })
  kind: DisposalItemKind;

  /** The sample itself, or the one a culture was grown from. */
  @Column({ type: 'uuid', nullable: true })
  sampleId: string | null;

  @ManyToOne(() => LabSample, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'sample_id' })
  sample?: LabSample | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  name: string | null;

  /** "3 ta Petri kosachasi", "50 ml" */
  @Column({ type: 'varchar', length: 100, nullable: true })
  quantity: string | null;

  /** false after the entry is cancelled, so that the sample can be written down again. */
  @Column({ default: true })
  active: boolean;
}
