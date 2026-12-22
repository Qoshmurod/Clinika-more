import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { ContractPaymentStatus, PatientContractStatus } from '../../../common/constants/enums';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { Patient } from '../../patients/entities/patient.entity';
import { Contract } from '../../payments/entities/contract.entity';
import { User } from '../../users/entities/user.entity';
import { PatientContractItem } from './patient-contract-item.entity';

const money = { type: 'numeric' as const, precision: 14, scale: 2, transformer: numericTransformer, default: 0 };

/** Pre-agreed package of services for one patient (not to be confused with corporate `Contract`). */
@Check('chk_patient_contracts_amounts', `"total_amount" >= 0 AND "paid_amount" >= 0`)
@Entity('patient_contracts')
@Index('idx_patient_contracts_patient', ['patientId'])
@Index('idx_patient_contracts_status', ['status'])
@Index('idx_patient_contracts_created_at', ['createdAt'])
export class PatientContract {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @BranchColumn()
  branchId: string;

  @Index('uq_patient_contracts_number', { unique: true })
  @Column({ length: 20 })
  contractNumber: string;

  @Column('uuid')
  patientId: string;

  @ManyToOne(() => Patient, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient;

  @Column({ type: 'text' })
  diagnosis: string;

  @Column({ type: 'enum', enum: PatientContractStatus, enumName: 'patient_contract_status', default: PatientContractStatus.DRAFT })
  status: PatientContractStatus;

  /** Σ(price × quantity); frozen at activation. */
  @Column(money)
  totalAmount: number;

  /** Net money received (paid − refunded), mirrored from the linked payment. */
  @Column(money)
  paidAmount: number;

  @Column({ type: 'enum', enum: ContractPaymentStatus, enumName: 'contract_payment_status', default: ContractPaymentStatus.UNPAID })
  paymentStatus: ContractPaymentStatus;

  @Column({ default: false })
  allowCredit: boolean;

  @Column({ type: 'uuid', nullable: true })
  payerContractId: string | null;

  @ManyToOne(() => Contract, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'payer_contract_id' })
  payerContract?: Contract | null;

  @Column({ type: 'date', nullable: true })
  validUntil: string | null;

  @Column({ type: 'text', nullable: true })
  paymentTerms: string | null;

  @Index('uq_patient_contracts_token', { unique: true })
  @Column({ length: 64 })
  verificationToken: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  cancelReason: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  activatedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @OneToMany(() => PatientContractItem, (item) => item.contract)
  items?: PatientContractItem[];
}
