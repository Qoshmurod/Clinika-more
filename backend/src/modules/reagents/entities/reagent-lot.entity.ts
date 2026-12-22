import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { User } from '../../users/entities/user.entity';
import { ReagentMovement } from './reagent-movement.entity';
import { Reagent } from './reagent.entity';

/**
 * A received batch with its expiry date. `remaining` goes down first-expired-first-out with every outgoing movement;
 * stock received without an expiry date is not in any lot ("untracked").
 */
@Entity('reagent_lots')
@Index('idx_reagent_lots_reagent_expiry', ['reagentId', 'expiresOn'])
@Check('chk_reagent_lots_qty', `"received_qty" > 0 AND "remaining_qty" >= 0 AND "remaining_qty" <= "received_qty"`)
export class ReagentLot {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  reagentId: string;

  @ManyToOne(() => Reagent, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reagent_id' })
  reagent?: Reagent;

  @Column({ type: 'varchar', length: 60, nullable: true })
  lotNumber: string | null;

  /** Usable through this day. */
  @Column({ type: 'date' })
  expiresOn: string;

  @Column({ type: 'numeric', precision: 14, scale: 3, transformer: numericTransformer })
  receivedQty: number;

  @Column({ type: 'numeric', precision: 14, scale: 3, transformer: numericTransformer })
  remainingQty: number;

  /** The IN movement that brought the batch. */
  @Column({ type: 'uuid', nullable: true })
  movementId: string | null;

  @ManyToOne(() => ReagentMovement, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'movement_id' })
  movement?: ReagentMovement | null;

  /** Last expiry alert sent: 0 none, 1 expires soon, 2 expired. */
  @Column({ type: 'smallint', default: 0 })
  alertLevel: number;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
