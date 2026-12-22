import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { Contract } from '../../payments/entities/contract.entity';
import { User } from '../../users/entities/user.entity';

/** Money the organization paid the clinic (bank transfer); the credit side of the reconciliation act. */
@Entity('contract_settlements')
@Check('chk_contract_settlements_amount', '"amount" > 0')
@Index('idx_contract_settlements_contract_day', ['contractId', 'paidOn'])
export class ContractSettlement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  contractId: string;

  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id' })
  contract?: Contract;

  /** Clinic-local day the money arrived. */
  @Column({ type: 'date' })
  paidOn: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: numericTransformer })
  amount: number;

  /** Payment order number (to‘lov topshiriqnomasi). */
  @Column({ type: 'varchar', length: 50, nullable: true })
  documentNumber: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
