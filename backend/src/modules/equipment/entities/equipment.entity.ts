import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { Department } from '../../departments/entities/department.entity';
import { User } from '../../users/entities/user.entity';

export const EQUIPMENT_STATUSES = ['ACTIVE', 'REPAIR', 'DECOMMISSIONED'] as const;
export type EquipmentStatus = (typeof EQUIPMENT_STATUSES)[number];

/**
 * A lab device (analyzer, scales, thermostat...) with its metrological verification and service due dates.
 * `*_alert` is the last alert level sent (0 none, 1 due soon, 2 overdue).
 */
@Entity('equipment')
@Check('chk_equipment_status', `"status" IN ('ACTIVE', 'REPAIR', 'DECOMMISSIONED')`)
@Check('chk_equipment_alerts', '"verification_alert" BETWEEN 0 AND 2 AND "service_alert" BETWEEN 0 AND 2')
export class Equipment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @BranchColumn()
  branchId: string;

  @Column({ length: 200 })
  name: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  model: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  manufacturer: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  serialNumber: string | null;

  @Index('idx_equipment_inventory')
  @Column({ type: 'varchar', length: 100, nullable: true })
  inventoryNumber: string | null;

  @Index('idx_equipment_department')
  @Column({ type: 'uuid', nullable: true })
  departmentId: string | null;

  @ManyToOne(() => Department, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'department_id' })
  department?: Department | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  location: string | null;

  @Column({ type: 'date', nullable: true })
  commissionedOn: string | null;

  @Column({ type: 'varchar', length: 15, default: 'ACTIVE' })
  status: EquipmentStatus;

  /** Months between metrological verifications; null = the device is not subject to verification. */
  @Column({ type: 'int', nullable: true })
  verificationIntervalMonths: number | null;

  @Column({ type: 'date', nullable: true })
  lastVerifiedOn: string | null;

  @Index('idx_equipment_next_verification')
  @Column({ type: 'date', nullable: true })
  nextVerificationOn: string | null;

  @Column({ type: 'int', nullable: true })
  serviceIntervalMonths: number | null;

  @Column({ type: 'date', nullable: true })
  lastServicedOn: string | null;

  @Index('idx_equipment_next_service')
  @Column({ type: 'date', nullable: true })
  nextServiceOn: string | null;

  @Column({ type: 'smallint', default: 0 })
  verificationAlert: number;

  @Column({ type: 'smallint', default: 0 })
  serviceAlert: number;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  note: string | null;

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
