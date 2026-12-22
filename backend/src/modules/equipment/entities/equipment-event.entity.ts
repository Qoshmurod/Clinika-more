import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Equipment } from './equipment.entity';

export const EQUIPMENT_EVENT_TYPES = ['VERIFICATION', 'SERVICE', 'REPAIR', 'NOTE'] as const;
export type EquipmentEventType = (typeof EQUIPMENT_EVENT_TYPES)[number];

const nullableMoney = { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) };

/** The device log: verifications (with certificate number), services, repairs, notes. */
@Entity('equipment_events')
@Check('chk_equipment_events_type', `"type" IN ('VERIFICATION', 'SERVICE', 'REPAIR', 'NOTE')`)
@Index('idx_equipment_events_equipment_day', ['equipmentId', 'doneOn'])
export class EquipmentEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  equipmentId: string;

  @ManyToOne(() => Equipment, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'equipment_id' })
  equipment?: Equipment;

  @Column({ type: 'varchar', length: 15 })
  type: EquipmentEventType;

  @Column({ type: 'date' })
  doneOn: string;

  /** Verification certificate valid until (overrides the interval). */
  @Column({ type: 'date', nullable: true })
  validUntil: string | null;

  /** Certificate / act number. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  documentNumber: string | null;

  /** Who did it (verification centre, service company, engineer). */
  @Column({ type: 'varchar', length: 200, nullable: true })
  performedBy: string | null;

  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: nullableMoney })
  cost: number | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  note: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
