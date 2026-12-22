import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { MedicalService } from '../../services/entities/service.entity';
import { User } from '../../users/entities/user.entity';

/** Several services sold together for one price (e.g. a preventive check-up). Internal: not shown on the website. */
@Entity('service_packages')
@Check('chk_service_packages_price', '"price" >= 0')
export class ServicePackage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 30 })
  code: string;

  @Column({ length: 200 })
  name: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: numericTransformer })
  price: number;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  description: string | null;

  @Column({ default: true })
  isActive: boolean;

  @OneToMany(() => ServicePackageItem, (i) => i.package)
  items?: ServicePackageItem[];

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

@Entity('service_package_items')
@Index('idx_service_package_items_service', ['serviceId'])
export class ServicePackageItem {
  @PrimaryColumn('uuid')
  packageId: string;

  @PrimaryColumn('uuid')
  serviceId: string;

  @ManyToOne(() => ServicePackage, (p) => p.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'package_id' })
  package?: ServicePackage;

  @ManyToOne(() => MedicalService, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'service_id' })
  service?: MedicalService;

  @Column({ type: 'int', default: 0 })
  sortOrder: number;
}
