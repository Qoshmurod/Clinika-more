import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { ReagentMovement } from '../../reagents/entities/reagent-movement.entity';
import { ReagentLot } from '../../reagents/entities/reagent-lot.entity';
import { Reagent } from '../../reagents/entities/reagent.entity';
import { MedicalService } from '../../services/entities/service.entity';
import { User } from '../../users/entities/user.entity';

const nullableNumber = { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) };

/** How much of a reagent one test of a service uses (in the reagent's own unit). */
@Entity('reagent_norms')
@Unique('uq_reagent_norms', ['serviceId', 'reagentId'])
@Check('chk_reagent_norms_amount', '"amount" > 0')
export class ReagentNorm {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_reagent_norms_service')
  @Column('uuid')
  serviceId: string;

  @ManyToOne(() => MedicalService, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'service_id' })
  service?: MedicalService;

  @Index('idx_reagent_norms_reagent')
  @Column('uuid')
  reagentId: string;

  @ManyToOne(() => Reagent, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reagent_id' })
  reagent?: Reagent;

  /** Per test, in the reagent's unit (6 decimals: one kit covers many tests). For a culture medium: liters × g/L. */
  @Column({ type: 'numeric', precision: 18, scale: 6, transformer: numericTransformer })
  amount: number;

  /** Culture media only: liters of prepared medium one test uses. */
  @Column({ type: 'numeric', precision: 12, scale: 4, nullable: true, transformer: nullableNumber })
  mediumLiters: number | null;

  /** Culture media only: grams of dry powder per liter of prepared medium. */
  @Column({ type: 'numeric', precision: 12, scale: 3, nullable: true, transformer: nullableNumber })
  powderGramsPerLiter: number | null;

  /** The analysis stage this reagent is used in (1 = first). A test whose result came out earlier does not use it. */
  @Column({ type: 'smallint', default: 1 })
  stage: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

/** Named, ordered stages of a service's analysis (bacteriology: enrichment, plating, confirmation). */
@Entity('reagent_norm_stages')
export class ReagentNormStage {
  @PrimaryColumn('uuid')
  serviceId: string;

  @PrimaryColumn({ type: 'smallint' })
  position: number;

  @Column({ length: 100 })
  name: string;
}

/**
 * The stage at which a registered test's result came out: norm lines of later stages are not deducted for it.
 * One row per ticket service line (all of its quantity). Changes are audit-logged.
 */
@Entity('lab_stage_stops')
@Unique('uq_lab_stage_stops_line', ['ticketServiceId'])
@Index('idx_lab_stage_stops_day_service', ['day', 'serviceId'])
export class LabStageStop {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  ticketServiceId: string;

  @Column('uuid')
  serviceId: string;

  @Column({ type: 'date' })
  day: string;

  /** last stage done */
  @Column({ type: 'smallint' })
  stage: number;

  @Column({ type: 'varchar', length: 300, nullable: true })
  reason: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'uuid', nullable: true })
  updatedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'updated_by_id' })
  updatedBy?: User | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

/** The daily norm deduction of a reagent: one row per day and reagent, so a day is never deducted twice. */
@Entity('reagent_norm_runs')
@Unique('uq_reagent_norm_runs', ['day', 'reagentId'])
export class ReagentNormRun {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'date' })
  day: string;

  @Index('idx_reagent_norm_runs_reagent')
  @Column('uuid')
  reagentId: string;

  @ManyToOne(() => Reagent, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reagent_id' })
  reagent?: Reagent;

  /** Registered tests of the day that use this reagent. */
  @Column({ type: 'int' })
  tests: number;

  /** Control (QC) runs of the day that use this reagent; they consume reagent like patient tests. */
  @Column({ type: 'int', default: 0 })
  controls: number;

  /** Exact expected use (6 decimals); the deduction rounds the running total so small amounts are never lost. */
  @Column({ type: 'numeric', precision: 18, scale: 6, transformer: numericTransformer })
  expected: number;

  @Column({ type: 'numeric', precision: 14, scale: 3, transformer: numericTransformer })
  deducted: number;

  /** Needed but not in stock: tests done with reagent that was never received (or a wrong norm). */
  @Column({ type: 'numeric', precision: 14, scale: 3, transformer: numericTransformer })
  shortfall: number;

  @Column({ type: 'uuid', nullable: true })
  movementId: string | null;

  @ManyToOne(() => ReagentMovement, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'movement_id' })
  movement?: ReagentMovement | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

export const INVENTORY_STATUSES = ['DRAFT', 'CONFIRMED', 'CANCELLED'] as const;
export type InventoryStatus = (typeof INVENTORY_STATUSES)[number];

/** A stock count: one person counts (DRAFT), a second person confirms and the differences become ADJUST movements. */
@Entity('reagent_inventories')
@Check('chk_reagent_inventories_status', `"status" IN ('DRAFT', 'CONFIRMED', 'CANCELLED')`)
@Index('idx_reagent_inventories_created', ['createdAt'])
export class ReagentInventory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 10, default: 'DRAFT' })
  status: InventoryStatus;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ type: 'uuid', nullable: true })
  countedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'counted_by_id' })
  countedBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'uuid', nullable: true })
  confirmedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'confirmed_by_id' })
  confirmedBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  confirmedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @OneToMany(() => ReagentInventoryLine, (l) => l.inventory)
  lines?: ReagentInventoryLine[];
}

@Entity('reagent_inventory_lines')
@Unique('uq_reagent_inventory_lines', ['inventoryId', 'reagentId'])
@Check('chk_reagent_inventory_lines_counted', '"counted" >= 0')
export class ReagentInventoryLine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  inventoryId: string;

  @ManyToOne(() => ReagentInventory, (i) => i.lines, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'inventory_id' })
  inventory?: ReagentInventory;

  @Index('idx_reagent_inventory_lines_reagent')
  @Column('uuid')
  reagentId: string;

  @ManyToOne(() => Reagent, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reagent_id' })
  reagent?: Reagent;

  @Column({ type: 'numeric', precision: 14, scale: 3, transformer: numericTransformer })
  counted: number;

  /** The system stock when the count was confirmed (null while DRAFT). */
  @Column({ type: 'numeric', precision: 14, scale: 3, nullable: true, transformer: nullableNumber })
  systemQty: number | null;

  /** counted − systemQty (negative = shortage). */
  @Column({ type: 'numeric', precision: 14, scale: 3, nullable: true, transformer: nullableNumber })
  diff: number | null;

  @Column({ type: 'uuid', nullable: true })
  movementId: string | null;

  @ManyToOne(() => ReagentMovement, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'movement_id' })
  movement?: ReagentMovement | null;
}

export const WRITEOFF_REASONS = ['EXPIRED', 'DAMAGED', 'SPILLED', 'CALIBRATION', 'OTHER'] as const;
export type WriteoffReason = (typeof WRITEOFF_REASONS)[number];
export const WRITEOFF_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type WriteoffStatus = (typeof WRITEOFF_STATUSES)[number];

/** A request to write a reagent off (expired, broken…); the stock changes only when a second person approves it. */
@Entity('reagent_writeoffs')
@Check('chk_reagent_writeoffs_quantity', '"quantity" > 0')
@Check('chk_reagent_writeoffs_status', `"status" IN ('PENDING', 'APPROVED', 'REJECTED')`)
@Check('chk_reagent_writeoffs_reason', `"reason" IN ('EXPIRED', 'DAMAGED', 'SPILLED', 'CALIBRATION', 'OTHER')`)
@Index('idx_reagent_writeoffs_status', ['status', 'requestedAt'])
export class ReagentWriteoff {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_reagent_writeoffs_reagent')
  @Column('uuid')
  reagentId: string;

  @ManyToOne(() => Reagent, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reagent_id' })
  reagent?: Reagent;

  @Column({ type: 'numeric', precision: 14, scale: 3, transformer: numericTransformer })
  quantity: number;

  @Column({ type: 'varchar', length: 15 })
  reason: WriteoffReason;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ type: 'varchar', length: 10, default: 'PENDING' })
  status: WriteoffStatus;

  @Column({ type: 'uuid', nullable: true })
  requestedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'requested_by_id' })
  requestedBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  requestedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  decidedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'decided_by_id' })
  decidedBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  decisionNote: string | null;

  /** The batch being written off (expired), taken first when approved. */
  @Column({ type: 'uuid', nullable: true })
  lotId: string | null;

  @ManyToOne(() => ReagentLot, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'lot_id' })
  lot?: ReagentLot | null;

  @Column({ type: 'uuid', nullable: true })
  movementId: string | null;

  @ManyToOne(() => ReagentMovement, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'movement_id' })
  movement?: ReagentMovement | null;
}

/**
 * Control runs (nazorat) of one service on one day: kit controls, calibrators, QC samples. They use reagent like a
 * patient test, so the norm deduction counts (tests + controls) × norm. Entered by lab staff; a run entered for a day
 * that was already deducted is deducted at once and reported to the security chat.
 */
@Entity('reagent_control_runs')
@Check('chk_reagent_control_runs_runs', '"runs" BETWEEN 1 AND 10000')
@Index('idx_reagent_control_runs_day', ['day', 'serviceId'])
export class ReagentControlRun {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'date' })
  day: string;

  @Index('idx_reagent_control_runs_service')
  @Column('uuid')
  serviceId: string;

  @ManyToOne(() => MedicalService, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'service_id' })
  service?: MedicalService;

  @Column({ type: 'int' })
  runs: number;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  cancelledById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'cancelled_by_id' })
  cancelledBy?: User | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  cancelReason: string | null;
}
