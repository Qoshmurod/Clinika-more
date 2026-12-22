import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { User } from '../../users/entities/user.entity';
import { Reagent } from './reagent.entity';

export enum ReagentMovementType {
  /** Received into stock. */
  IN = 'IN',
  /** Used up / written off. */
  OUT = 'OUT',
  /** Stock count correction: `change` is the difference to the counted amount. */
  ADJUST = 'ADJUST',
}

export type ReagentMovementSource = 'NORM' | 'INVENTORY' | 'WRITEOFF';

/** One stock change of a reagent. Rows are never edited or deleted: a mistake is fixed by a new movement. */
@Entity('reagent_movements')
@Index('idx_reagent_movements_reagent_created', ['reagentId', 'createdAt'])
@Check('chk_reagent_movements_amounts', `"change" <> 0 AND "balance_after" >= 0`)
export class ReagentMovement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  reagentId: string;

  @ManyToOne(() => Reagent, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reagent_id' })
  reagent?: Reagent;

  @Column({ type: 'varchar', length: 10 })
  type: ReagentMovementType;

  /** Signed: positive adds to the stock, negative takes from it. */
  @Column({ type: 'numeric', precision: 14, scale: 3, transformer: numericTransformer })
  change: number;

  @Column({ type: 'numeric', precision: 14, scale: 3, transformer: numericTransformer })
  balanceAfter: number;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  /** IN only: price of one unit on this receipt (so‘m). Null = not entered. */
  @Column({ type: 'numeric', precision: 16, scale: 2, nullable: true, transformer: numericTransformer })
  unitPrice: number | null;

  /** Where an automatic movement came from: NORM (daily norm deduction), INVENTORY (confirmed count), WRITEOFF (approved write-off). Null = entered by hand. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  source: ReagentMovementSource | null;

  @Index('idx_reagent_movements_created_by')
  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
