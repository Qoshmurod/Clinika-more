import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Contract } from '../../payments/entities/contract.entity';
import { User } from '../../users/entities/user.entity';

export enum GuaranteeLetterKind {
  TEMPLATE = 'TEMPLATE',
  LETTER = 'LETTER',
}

/** A guarantee letter (or a blank template of one), optionally tied to an organization contract (spec §7.1). */
@Entity('guarantee_letters')
@Index('idx_guarantee_letters_kind_created', ['kind', 'createdAt'])
export class GuaranteeLetter {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 200 })
  title: string;

  @Column({ type: 'enum', enum: GuaranteeLetterKind, enumName: 'guarantee_letter_kind' })
  kind: GuaranteeLetterKind;

  @Index('idx_guarantee_letters_contract')
  @Column({ type: 'uuid', nullable: true })
  contractId: string | null;

  @ManyToOne(() => Contract, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'contract_id' })
  contract?: Contract | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ length: 200 })
  fileName: string;

  @Column({ length: 100 })
  fileMime: string;

  @Column({ type: 'int' })
  fileSize: number;

  /** Loaded only for downloads. */
  @Column({ type: 'bytea', select: false })
  fileData?: Buffer;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
