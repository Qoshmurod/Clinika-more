import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** A clinic of the network. Name index, single main branch and address checks live in the Branches migration. */
@Entity('branches')
export class Branch {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Short public code, used in the queue screen address (`/display?branch=SAM-1`). */
  @Column({ length: 20, unique: true })
  code: string;

  @Column({ length: 150 })
  name: string;

  @Column({ type: 'smallint', nullable: true })
  regionId: number | null;

  @Column({ type: 'int', nullable: true })
  districtId: number | null;

  /** Empty address / phone = those of the clinic settings. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  address: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  phone: string | null;

  @Column({ default: false })
  isMain: boolean;

  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
