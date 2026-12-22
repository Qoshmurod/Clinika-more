import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { PaymentMethod } from '../../../common/constants/enums';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { PaymentItem } from '../../payments/entities/payment-item.entity';
import { Payment } from '../../payments/entities/payment.entity';
import { DayClosure } from './day-closure.entity';

/** One confirmed line: money of one method for a payment, or (single-method payment) for one of its services. */
@Entity('day_closure_items')
@Index('idx_day_closure_items_closure', ['closureId'])
@Index('idx_day_closure_items_payment', ['paymentId'])
export class DayClosureItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  closureId: string;

  @ManyToOne(() => DayClosure, (closure) => closure.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'closure_id' })
  closure?: DayClosure;

  @Column('uuid')
  paymentId: string;

  @ManyToOne(() => Payment, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'payment_id' })
  payment?: Payment;

  @Column({ type: 'uuid', nullable: true })
  paymentItemId: string | null;

  @ManyToOne(() => PaymentItem, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'payment_item_id' })
  paymentItem?: PaymentItem | null;

  @Column({ length: 300 })
  label: string;

  @Column({ type: 'enum', enum: PaymentMethod, enumName: 'payment_method' })
  method: PaymentMethod;

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: numericTransformer })
  amount: number;
}
