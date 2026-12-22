import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Patient } from '../../patients/entities/patient.entity';
import { Contract } from '../../payments/entities/contract.entity';

/** A patient on an organization contract's client list (spec §6.1). */
@Entity('contract_clients')
@Index('uq_contract_clients_contract_patient', ['contractId', 'patientId'], { unique: true })
export class ContractClient {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  contractId: string;

  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id' })
  contract?: Contract;

  @Index('idx_contract_clients_patient')
  @Column({ type: 'uuid' })
  patientId: string;

  @ManyToOne(() => Patient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient;

  /** Job title from the list ("Lavozim"). */
  @Column({ type: 'varchar', length: 150, nullable: true })
  position: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
