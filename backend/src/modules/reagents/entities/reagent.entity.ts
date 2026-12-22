import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { numericTransformer } from '../../../common/transformers/numeric.transformer';
import { Department } from '../../departments/entities/department.entity';
import { User } from '../../users/entities/user.entity';

/**
 * A stocked consumable (reagent, test kit, tube...). `quantity` is the running stock, changed only through
 * `reagent_movements`; `alertLevel` is the last low-stock alert sent (0 none, 1 at/below the minimum, 2 out of stock).
 */
@Entity('reagents')
@Check('chk_reagents_amounts', `"quantity" >= 0 AND "min_quantity" >= 0 AND "alert_level" BETWEEN 0 AND 2`)
export class Reagent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @BranchColumn()
  branchId: string;

  @Column({ length: 200 })
  name: string;

  /** Free-text unit shown next to amounts ("dona", "ml", "test", "quti"). */
  @Column({ length: 30 })
  unit: string;

  @Index('idx_reagents_department')
  @Column({ type: 'uuid', nullable: true })
  departmentId: string | null;

  @ManyToOne(() => Department, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'department_id' })
  department?: Department | null;

  @Column({ type: 'numeric', precision: 14, scale: 3, default: 0, transformer: numericTransformer })
  quantity: number;

  /** Alert when the stock falls to this amount or below (0 = alert only when it runs out). */
  @Column({ type: 'numeric', precision: 14, scale: 3, default: 0, transformer: numericTransformer })
  minQuantity: number;

  @Column({ type: 'smallint', default: 0 })
  alertLevel: number;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ default: true })
  isActive: boolean;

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
