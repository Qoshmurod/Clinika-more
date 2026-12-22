import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { PaymentMethod, PaymentStatus } from '../../../common/constants/enums';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { Patient } from '../../patients/entities/patient.entity';
import { User } from '../../users/entities/user.entity';
import { Contract } from './contract.entity';
import { PaymentItem } from './payment-item.entity';
import { PaymentTransaction } from './payment-transaction.entity';
import type { QueueTicket } from '../../queues/entities/queue-ticket.entity';
import type { PatientContract } from '../../patient-contracts/entities/patient-contract.entity';

const money = { type: 'numeric' as const, precision: 14, scale: 2, transformer: numericTransformer, default: 0 };

@Check('chk_payments_amounts', `"total_amount" >= 0 AND "paid_amount" >= 0 AND "remaining_amount" >= 0 AND "refunded_amount" >= 0 AND "refunded_amount" <= "paid_amount"`)
@Entity('payments')
@Index('idx_payments_created_at', ['createdAt'])
@Index('idx_payments_status', ['status'])
@Index('idx_payments_method', ['method'])
@Index('idx_payments_patient', ['patientId'])
@Index('idx_payments_deleted_at', ['deletedAt'])
export class Payment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @BranchColumn()
  branchId: string;

  @Index('uq_payments_receipt_number', { unique: true })
  @Column({ length: 30 })
  receiptNumber: string;

  /** Client generated key → duplicate payment protection. */
  @Index('uq_payments_idempotency_key', { unique: true })
  @Column({ type: 'varchar', length: 64, nullable: true })
  idempotencyKey: string | null;

  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient;

  @Column(money)
  totalAmount: number;

  @Column(money)
  paidAmount: number;

  @Column(money)
  remainingAmount: number;

  @Column(money)
  refundedAmount: number;

  @Column({ type: 'enum', enum: PaymentMethod, enumName: 'payment_method' })
  method: PaymentMethod;

  @Column({ type: 'enum', enum: PaymentStatus, enumName: 'payment_status' })
  status: PaymentStatus;

  @Index('idx_payments_contract')
  @Column({ type: 'uuid', nullable: true })
  contractId: string | null;

  @ManyToOne(() => Contract, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'contract_id' })
  contract?: Contract | null;

  /** Set when this payment bills a patient contract (one payment per contract). */
  @Index('uq_payments_patient_contract', { unique: true })
  @Column({ type: 'uuid', nullable: true })
  patientContractId: string | null;

  @ManyToOne('PatientContract', { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'patient_contract_id' })
  patientContract?: PatientContract | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  cancelReason: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  /** Last edit (spec §5.3); the old values live in the audit log. */
  @Column({ type: 'timestamptz', nullable: true })
  editedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  editedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'edited_by_id' })
  editedBy?: User | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  editReason: string | null;

  /** Soft delete (spec D5): TypeORM finders / query builders skip these rows; raw SQL must add `deleted_at IS NULL`. */
  @DeleteDateColumn({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  deletedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'deleted_by_id' })
  deletedBy?: User | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  deleteReason: string | null;

  @OneToMany(() => PaymentItem, (item) => item.payment)
  items: PaymentItem[];

  @OneToMany(() => PaymentTransaction, (tx) => tx.payment)
  transactions?: PaymentTransaction[];

  queueTickets?: QueueTicket[];

  /** `GET /payments/:id` only: the created day or a movement day is closed (edit / delete / cancel → 409 DAY_CLOSED). */
  dayClosed?: boolean;

  /** Reports page / exports only: the method shown there — cash confirmed by its day close is shown as CARD. */
  reportMethod?: PaymentMethod;

  /** The viewer sees only the services of their departments (amounts are that share). */
  scopedPartial?: boolean;
}
