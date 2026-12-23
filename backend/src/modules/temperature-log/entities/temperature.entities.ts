import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { Equipment } from '../../equipment/entities/equipment.entity';
import { User } from '../../users/entities/user.entity';
import type { TemperatureShift } from '../domain/temperature';

const nullableNumber = { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) };

/** A place where the temperature is read: a fridge, one chamber of it, a freezer, a thermostat. */
@Entity('temperature_points')
export class TemperaturePoint {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_temperature_points_equipment')
  @Column('uuid')
  equipmentId: string;

  @ManyToOne(() => Equipment, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'equipment_id' })
  equipment?: Equipment;

  /** Chamber or shelf; empty when the device has one point. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  name: string | null;

  /** No readings are expected from this day on. */
  @Column({ type: 'date', nullable: true })
  closedOn: string | null;

  @OneToMany(() => TemperatureScheduleEntity, (s) => s.point)
  schedules?: TemperatureScheduleEntity[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

/** Allowed range and expected readings from a day on. A change adds a row, so earlier days keep the rules they had. */
@Entity('temperature_schedules')
@Unique('uq_temperature_schedules_from', ['pointId', 'validFrom'])
@Check('chk_temperature_schedules_limits', '("low" IS NOT NULL OR "high" IS NOT NULL) AND ("low" IS NULL OR "high" IS NULL OR "low" <= "high")')
export class TemperatureScheduleEntity {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  pointId: string;

  @ManyToOne(() => TemperaturePoint, (p) => p.schedules, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'point_id' })
  point?: TemperaturePoint;

  @Column({ type: 'date' })
  validFrom: string;

  @Column({ type: 'numeric', precision: 5, scale: 1, nullable: true, transformer: nullableNumber })
  low: number | null;

  @Column({ type: 'numeric', precision: 5, scale: 1, nullable: true, transformer: nullableNumber })
  high: number | null;

  @Column({ type: 'jsonb' })
  shifts: TemperatureShift[];

  @Column({ type: 'jsonb' })
  weekdays: number[];

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}

/** One reading. The limits are copied, so a later change of the range does not re-judge it. */
@Entity('temperature_readings')
@Unique('uq_temperature_readings_slot', ['pointId', 'day', 'shift'])
@Index('idx_temperature_readings_day', ['day'])
@Check('chk_temperature_readings_value', '"value" IS NOT NULL OR "note" IS NOT NULL')
export class TemperatureReading {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  pointId: string;

  @ManyToOne(() => TemperaturePoint, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'point_id' })
  point?: TemperaturePoint;

  @Column({ type: 'date' })
  day: string;

  /** Position in the shifts of that day's schedule, from 0. */
  @Column({ type: 'smallint' })
  shift: number;

  /** null: not measured, `note` says why. */
  @Column({ type: 'numeric', precision: 5, scale: 1, nullable: true, transformer: nullableNumber })
  value: number | null;

  @Column({ type: 'numeric', precision: 5, scale: 1, nullable: true, transformer: nullableNumber })
  low: number | null;

  @Column({ type: 'numeric', precision: 5, scale: 1, nullable: true, transformer: nullableNumber })
  high: number | null;

  @Column({ default: false })
  isOut: boolean;

  /** Written down after its time had passed. */
  @Column({ default: false })
  isLate: boolean;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  /** What was done about a reading out of the range. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  action: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  /** Last correction of the value; the audit log keeps the old one. */
  @Column({ type: 'timestamptz', nullable: true })
  correctedAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  correctReason: string | null;
}
