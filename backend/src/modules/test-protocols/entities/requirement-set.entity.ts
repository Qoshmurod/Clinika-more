import { Check, Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { LabTest } from '../../lab-reports/entities/lab-test.entity';
import { MedicalService } from '../../services/entities/service.entity';
import { OBJECT_KINDS, ObjectKind } from '../../sampling-acts/domain/act-rules';

export const nullableNumber = { to: (v: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) };

/** What a kind of site sample is tested for and the limits it must meet, entered by the laboratory from its normative documents. */
@Entity('requirement_sets')
@Check('chk_requirement_sets_kind', `"kind" IN (${OBJECT_KINDS.map((k) => `'${k}'`).join(', ')})`)
export class RequirementSet {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 12 })
  kind: ObjectKind;

  @Column({ length: 200 })
  name: string;

  /** The document the limits come from. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  objectDocument: string | null;

  /** The document(s) of the test methods. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  methodDocument: string | null;

  @Column({ default: true })
  isActive: boolean;

  @OneToMany(() => RequirementSetItem, (i) => i.set)
  items?: RequirementSetItem[];

  @OneToMany(() => RequirementSetService, (s) => s.set)
  services?: RequirementSetService[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('requirement_set_items')
@Check('chk_requirement_set_items_limits', '"low" IS NULL OR "high" IS NULL OR "low" <= "high"')
export class RequirementSetItem {
  @PrimaryColumn('uuid')
  setId: string;

  @ManyToOne(() => RequirementSet, (s) => s.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'set_id' })
  set?: RequirementSet;

  @PrimaryColumn('uuid')
  testId: string;

  @ManyToOne(() => LabTest, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'test_id' })
  test?: LabTest;

  /** Row number in the protocol, from 1. */
  @Column({ type: 'smallint' })
  position: number;

  @Column({ type: 'numeric', precision: 16, scale: 6, nullable: true, transformer: nullableNumber })
  low: number | null;

  @Column({ type: 'numeric', precision: 16, scale: 6, nullable: true, transformer: nullableNumber })
  high: number | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  text: string | null;
}

/** A lab service done for every sample tested by this set; its reagent norms are written off. */
@Entity('requirement_set_services')
@Check('chk_requirement_set_services_quantity', '"quantity" BETWEEN 1 AND 100')
export class RequirementSetService {
  @PrimaryColumn('uuid')
  setId: string;

  @ManyToOne(() => RequirementSet, (s) => s.services, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'set_id' })
  set?: RequirementSet;

  @PrimaryColumn('uuid')
  serviceId: string;

  @ManyToOne(() => MedicalService, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'service_id' })
  service?: MedicalService;

  @Column({ type: 'smallint', default: 1 })
  quantity: number;
}
