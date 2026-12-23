import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Department } from '../../departments/entities/department.entity';

/** Ready text for a visit note. It is copied into the note, so changing a template changes no note. */
@Entity('medical_note_templates')
export class MedicalNoteTemplate {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 150 })
  name: string;

  /** null = offered in every department. */
  @Index('idx_medical_note_templates_department')
  @Column({ type: 'uuid', nullable: true })
  departmentId: string | null;

  @ManyToOne(() => Department, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'department_id' })
  department?: Department | null;

  @Column({ type: 'text', nullable: true })
  complaint: string | null;

  @Column({ type: 'text', nullable: true })
  anamnesis: string | null;

  @Column({ type: 'text', nullable: true })
  findings: string | null;

  @Column({ type: 'text', nullable: true })
  diagnosis: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  diagnosisCode: string | null;

  @Column({ type: 'text', nullable: true })
  recommendations: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
