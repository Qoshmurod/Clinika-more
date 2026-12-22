import { Column, Entity, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { Contract } from '../../payments/entities/contract.entity';

/** The organization's details printed on acts and invoices (one row per organization contract, optional). */
@Entity('contract_requisites')
export class ContractRequisites {
  @PrimaryColumn('uuid')
  contractId: string;

  @OneToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id' })
  contract?: Contract;

  @Column({ type: 'varchar', length: 20, nullable: true })
  taxId: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  address: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  bankName: string | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  bankAccount: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  bankMfo: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  directorName: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  accountantName: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
