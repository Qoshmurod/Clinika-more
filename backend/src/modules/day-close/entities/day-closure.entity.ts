import { Column, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { PaymentMethod } from '../../../common/constants/enums';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { User } from '../../users/entities/user.entity';
import { DayClosureItem } from './day-closure-item.entity';

/** A closed clinic-local day (spec §4.1): the cashier's confirmed lines and their totals. One row per date. */
@Entity('day_closures')
@Index('uq_day_closures_date', ['branchId', 'date'], { unique: true })
export class DayClosure {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @BranchColumn()
  branchId: string;

  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: numericTransformer })
  total: number;

  @Column({ type: 'int' })
  paymentsCount: number;

  /** `{ CASH, CARD, TRANSFER, CONTRACT }` — summed from the lines' own method. */
  @Column({ type: 'jsonb' })
  byMethod: Record<PaymentMethod, number>;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column('uuid')
  closedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'closed_by_id' })
  closedBy?: User;

  /** Database clock at insert (`clock_timestamp()`), not the client's or the transaction start. */
  @Column({ type: 'timestamptz' })
  closedAt: Date;

  /**
   * What the close saw under the day lock: the day's payments and money movements. Anything else on that day is
   * `closedAfter` — exact even for a checkout that started before the close and committed after it.
   */
  @Column({ type: 'uuid', array: true, default: () => "'{}'", select: false })
  snapshotPaymentIds: string[];

  @Column({ type: 'uuid', array: true, default: () => "'{}'", select: false })
  snapshotTxIds: string[];

  @OneToMany(() => DayClosureItem, (item) => item.closure)
  items?: DayClosureItem[];
}
