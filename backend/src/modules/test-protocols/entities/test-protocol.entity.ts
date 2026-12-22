import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, OneToOne, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { LAB_REPORT_STATUSES, LabReportStatus } from '../../lab-reports/entities/lab-report.entity';
import { LabResultType, LabTest } from '../../lab-reports/entities/lab-test.entity';
import { LabSample } from '../../lab-samples/entities/lab-sample.entity';
import { MedicalService } from '../../services/entities/service.entity';
import { User } from '../../users/entities/user.entity';
import { nullableNumber } from './requirement-set.entity';

/** Results of one site sample: entered (DRAFT), sent to the lab head (SUBMITTED), approved with a number, QR code and stored PDF. */
@Entity('test_protocols')
@Check('chk_test_protocols_status', `"status" IN (${LAB_REPORT_STATUSES.map((s) => `'${s}'`).join(', ')})`)
@Check('chk_test_protocols_approved', `"status" <> 'APPROVED' OR ("protocol_number" IS NOT NULL AND "verify_code" IS NOT NULL AND "pdf" IS NOT NULL AND "approved_at" IS NOT NULL)`)
@Check('chk_test_protocols_dates', '"tested_from" IS NULL OR "tested_to" IS NULL OR "tested_from" <= "tested_to"')
@Index('idx_test_protocols_status', ['status', 'updatedAt'])
export class TestProtocol {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('uq_test_protocols_sample', { unique: true })
  @Column('uuid')
  sampleId: string;

  @OneToOne(() => LabSample, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'sample_id' })
  sample?: LabSample;

  /** Given at the first approval and kept if the protocol is revoked and approved again. */
  @Index('uq_test_protocols_number', { unique: true })
  @Column({ type: 'varchar', length: 20, nullable: true })
  protocolNumber: string | null;

  /** How many times it was approved; from 2 on it is printed, so a revoked paper can be told apart. */
  @Column({ type: 'smallint', default: 0 })
  revision: number;

  @Column({ type: 'varchar', length: 10, default: 'DRAFT' })
  status: LabReportStatus;

  @Column({ type: 'varchar', length: 300, nullable: true })
  objectDocument: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  methodDocument: string | null;

  /** Marking on the product. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  marking: string | null;

  /** Temperature, humidity and the like during the tests. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  conditions: string | null;

  @Column({ type: 'date', nullable: true })
  testedFrom: string | null;

  @Column({ type: 'date', nullable: true })
  testedTo: string | null;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  note: string | null;

  @OneToMany(() => TestProtocolValue, (v) => v.protocol)
  values?: TestProtocolValue[];

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  submittedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  submittedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'submitted_by_id' })
  submittedBy?: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  approvedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  approvedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'approved_by_id' })
  approvedBy?: User | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  returnReason: string | null;

  @Index('uq_test_protocols_verify_code', { unique: true })
  @Column({ type: 'varchar', length: 16, nullable: true })
  verifyCode: string | null;

  /** The approved document exactly as issued. */
  @Column({ type: 'bytea', nullable: true, select: false })
  pdf?: Buffer | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

/** One indicator. Name, unit and requirement are snapshots: later catalog edits do not change them. */
@Entity('test_protocol_values')
export class TestProtocolValue {
  @PrimaryColumn('uuid')
  protocolId: string;

  @ManyToOne(() => TestProtocol, (p) => p.values, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'protocol_id' })
  protocol?: TestProtocol;

  @Index('idx_test_protocol_values_test')
  @PrimaryColumn('uuid')
  testId: string;

  @ManyToOne(() => LabTest, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'test_id' })
  test?: LabTest;

  @Column({ type: 'smallint' })
  position: number;

  @Column({ length: 200 })
  testName: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  unit: string | null;

  @Column({ type: 'varchar', length: 10 })
  resultType: LabResultType;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  options: string[];

  @Column({ type: 'numeric', precision: 16, scale: 6, nullable: true, transformer: nullableNumber })
  low: number | null;

  @Column({ type: 'numeric', precision: 16, scale: 6, nullable: true, transformer: nullableNumber })
  high: number | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  text: string | null;

  /** As printed: "12.5", "< 0.01", "Aniqlanmadi"; null = not measured yet. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  value: string | null;

  /** Null: no requirement, or the value does not decide it. */
  @Column({ type: 'boolean', nullable: true })
  conforms: boolean | null;
}

/** A lab service done for the sample of this protocol: counted by the reagent norms and the analyzer check on `day`. */
@Entity('test_protocol_services')
@Check('chk_test_protocol_services_quantity', '"quantity" BETWEEN 1 AND 100')
@Check('chk_test_protocol_services_stage', '"stage" IS NULL OR "stage" >= 1')
@Index('idx_test_protocol_services_day', ['day', 'serviceId'])
export class TestProtocolService {
  @PrimaryColumn('uuid')
  protocolId: string;

  @ManyToOne(() => TestProtocol, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'protocol_id' })
  protocol?: TestProtocol;

  @PrimaryColumn('uuid')
  serviceId: string;

  @ManyToOne(() => MedicalService, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'service_id' })
  service?: MedicalService;

  /** The day the analysis was started. */
  @Column({ type: 'date' })
  day: string;

  @Column({ type: 'smallint', default: 1 })
  quantity: number;

  /** Last analysis stage done (services split into stages); null = all stages. */
  @Column({ type: 'smallint', nullable: true })
  stage: number | null;
}
