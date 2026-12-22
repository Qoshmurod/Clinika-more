import { Check, Column, Entity, JoinColumn, OneToOne, PrimaryColumn } from 'typeorm';
import { LabSample } from '../../lab-samples/entities/lab-sample.entity';
import { OBJECT_KINDS, ObjectKind } from '../domain/act-rules';

/** What a site sample is. Quantities are text because each kind is measured differently ("500 ml", "100 sm²", "2 dona"). */
@Entity('lab_sample_objects')
@Check('chk_lab_sample_objects_kind', `"kind" IN (${OBJECT_KINDS.map((k) => `'${k}'`).join(', ')})`)
export class LabSampleObject {
  @PrimaryColumn('uuid')
  sampleId: string;

  @OneToOne(() => LabSample, (s) => s.object, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'sample_id' })
  sample?: LabSample;

  /** Row number in the act, from 1. */
  @Column({ type: 'smallint' })
  position: number;

  @Column({ type: 'varchar', length: 12 })
  kind: ObjectKind;

  @Column({ length: 200 })
  name: string;

  /** Where exactly: a tap, a table, an operating room. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  samplingPoint: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  manufacturer: string | null;

  @Column({ type: 'date', nullable: true })
  producedOn: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  productionShift: string | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  batchSize: string | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  batchNumber: string | null;

  /** Mass or volume of the sample. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  amount: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  documentNumber: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  packaging: string | null;

  /** The document the sampling follows. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  normativeDocument: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  purpose: string | null;
}
