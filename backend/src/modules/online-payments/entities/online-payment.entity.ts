import { Column, Entity, Generated, Index, JoinColumn, ManyToOne, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { Payment } from '../../payments/entities/payment.entity';

export enum OnlineProvider {
  PAYME = 'PAYME',
  CLICK = 'CLICK',
}

/** Payme transaction states (developer.help.paycom.uz, "Типы данных"); Click payments use the same values. */
export enum OnlineState {
  CREATED = 1,
  PERFORMED = 2,
  CANCELLED = -1,
  /** Cancelled after it was performed: the money went back to the payer. */
  REFUNDED = -2,
}

/** One provider transaction for a payment. Its money is booked in `payment_transactions` only when it is performed. */
@Entity('online_payments')
@Index('uq_online_payments_external', ['provider', 'externalId'], { unique: true })
@Index('idx_online_payments_payment', ['paymentId'])
@Index('idx_online_payments_provider_time', ['provider', 'providerTime'])
export class OnlinePayment {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Integer id for Click (`merchant_prepare_id` / `merchant_confirm_id` are ints). */
  @Column({ type: 'int', unique: true })
  @Generated('increment')
  number: number;

  @Column({ type: 'varchar', length: 10 })
  provider: OnlineProvider;

  /** Payme transaction id / Click `click_trans_id`. */
  @Column({ length: 64 })
  externalId: string;

  @Column('uuid')
  paymentId: string;

  @ManyToOne(() => Payment, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'payment_id' })
  payment?: Payment;

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: numericTransformer })
  amount: number;

  @Column({ type: 'smallint', default: OnlineState.CREATED })
  state: OnlineState;

  /** Payme cancel reason, or our own use of the same codes (3 = failed / released, 4 = timed out, 5 = refund). */
  @Column({ type: 'smallint', nullable: true })
  reason: number | null;

  /** Made with a provider's test key: no real money moved. */
  @Column({ default: false })
  isTest: boolean;

  /** Creation time at the provider. */
  @Column({ type: 'timestamptz' })
  providerTime: Date;

  /** While CREATED and before this moment the desk cannot change the payment. */
  @Column({ type: 'timestamptz' })
  heldUntil: Date;

  /** Set by the app, not the database: Payme must get the same millisecond on every repeat. */
  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  performedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  /** The employee who gave up waiting for it. */
  @Column({ type: 'uuid', nullable: true })
  releasedById: string | null;
}

/** The number a payer sees at Payme / Click. Random, so other patients' payments cannot be guessed from it. */
@Entity('online_payment_orders')
export class OnlinePaymentOrder {
  @BranchColumn()
  branchId: string;

  @PrimaryColumn('uuid')
  paymentId: string;

  @Column({ length: 12, unique: true })
  orderNo: string;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;
}
