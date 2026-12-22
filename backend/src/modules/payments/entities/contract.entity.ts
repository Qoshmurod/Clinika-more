import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { User } from '../../users/entities/user.entity';

/**
 * Organization/insurance agreement referenced by CONTRACT ("SHARTNOMA") payments (UI: "Tashkilot shartnomalari").
 * With at least one `contract_clients` row only listed patients may pay by it (spec §6.4).
 */
@Entity('contracts')
@Index('uq_contracts_number', ['branchId', 'contractNumber'], { unique: true })
@Check('chk_contracts_period', '"start_date" IS NULL OR "end_date" IS NULL OR "end_date" >= "start_date"')
@Check('chk_contracts_balance', '("amount_limit" IS NULL OR "amount_limit" >= 0) AND "alert_percent" BETWEEN 1 AND 99 AND "alert_level" BETWEEN 0 AND 2')
export class Contract {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @BranchColumn()
  branchId: string;

  @Column({ length: 100 })
  contractNumber: string;

  /** Nullable for contracts created before §6; required for new ones (DTO). */
  @Column({ type: 'varchar', length: 255, nullable: true })
  organization: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  /** Inclusive validity period (clinic-local dates); null = unbounded. */
  @Column({ type: 'date', nullable: true })
  startDate: string | null;

  @Column({ type: 'date', nullable: true })
  endDate: string | null;

  @Column({ default: true })
  isActive: boolean;

  /** Amount agreed with the organization; null = no limit. CONTRACT payments use it up (see contract-balance.ts). */
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: numericTransformer })
  amountLimit: number | null;

  /** Alert when this share (percent) of the amount is used. */
  @Column({ type: 'smallint', default: 80 })
  alertPercent: number;

  /** Last alert sent (0 none, 1 running low, 2 used up) — each alert goes once until the balance recovers. */
  @Column({ type: 'smallint', default: 0 })
  alertLevel: number;

  @Column({ type: 'varchar', length: 200, nullable: true })
  fileName: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  fileMime: string | null;

  @Column({ type: 'int', nullable: true })
  fileSize: number | null;

  /** The signed contract document — loaded only for downloads. */
  @Column({ type: 'bytea', nullable: true, select: false })
  fileData?: Buffer | null;

  /** Name of the last uploaded client list. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  clientsFileName: string | null;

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
