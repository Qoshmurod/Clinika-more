import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { PatientContract } from './patient-contract.entity';

/** One "issue tickets from the contract" operation; the unique key makes retries / double clicks idempotent. */
@Entity('patient_contract_usages')
@Index('idx_patient_contract_usages_contract', ['contractId'])
export class PatientContractUsage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  contractId: string;

  @ManyToOne(() => PatientContract, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'contract_id' })
  contract?: PatientContract;

  @Index('uq_patient_contract_usages_key', { unique: true })
  @Column({ length: 64 })
  idempotencyKey: string;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
