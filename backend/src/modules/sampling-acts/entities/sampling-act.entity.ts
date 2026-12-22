import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { LabSample } from '../../lab-samples/entities/lab-sample.entity';
import { Contract } from '../../payments/entities/contract.entity';
import { User } from '../../users/entities/user.entity';

/** Record of samples taken at an organization's site: where, when, by whom, and how they were brought. */
@Entity('sampling_acts')
@Check('chk_sampling_acts_times', '"delivered_at" >= "sampled_at"')
@Index('idx_sampling_acts_delivered', ['deliveredAt'])
export class SamplingAct {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('uq_sampling_acts_number', { unique: true })
  @Column({ length: 20 })
  actNumber: string;

  @Index('idx_sampling_acts_contract')
  @Column({ type: 'uuid', nullable: true })
  contractId: string | null;

  @ManyToOne(() => Contract, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'contract_id' })
  contract?: Contract | null;

  /** Name at the time of sampling: a later contract edit does not change the act. */
  @Column({ length: 255 })
  organization: string;

  /** The site: "Oshxona", "2-son bog‘cha"... */
  @Column({ length: 255 })
  objectName: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  address: string | null;

  @Column({ type: 'timestamptz' })
  sampledAt: Date;

  @Column({ type: 'timestamptz' })
  deliveredAt: Date;

  /** Transport and storage conditions on the way to the laboratory. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  conditions: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  reason: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  note: string | null;

  @Column({ length: 150 })
  samplerName: string;

  @Column({ type: 'varchar', length: 150, nullable: true })
  samplerPosition: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  representativeName: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  representativePosition: string | null;

  @OneToMany(() => LabSample, (s) => s.samplingAct)
  samples?: LabSample[];

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
