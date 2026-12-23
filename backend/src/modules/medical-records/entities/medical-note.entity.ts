import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, OneToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { BranchColumn } from '../../../common/branch-scope/branch-column';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { User } from '../../users/entities/user.entity';
import { Visit } from '../../visits/entities/visit.entity';

export const NOTE_FIELDS = ['complaint', 'anamnesis', 'findings', 'diagnosis', 'diagnosisCode', 'recommendations'] as const;
export type NoteField = (typeof NOTE_FIELDS)[number];
export type NoteStatus = 'DRAFT' | 'SIGNED';

/** What the doctor wrote about one visit. Triggers in the database refuse any change after signing. */
@Entity('medical_notes')
@Index('idx_medical_notes_drafts', ['doctorId'], { where: `"status" = 'DRAFT'` })
export class MedicalNote {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  visitId: string;

  @OneToOne(() => Visit, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'visit_id' })
  visit?: Visit;

  /** Author: the doctor who last saved the draft, fixed by signing. */
  @Column('uuid')
  doctorId: string;

  @ManyToOne(() => Doctor, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'doctor_id' })
  doctor?: Doctor;

  @Column({ type: 'varchar', length: 10, default: 'DRAFT' })
  status: NoteStatus;

  /** Raised by every save, so that two open windows cannot overwrite each other. */
  @Column({ type: 'int', default: 1 })
  version: number;

  @Column({ type: 'text', nullable: true })
  complaint: string | null;

  @Column({ type: 'text', nullable: true })
  anamnesis: string | null;

  @Column({ type: 'text', nullable: true })
  findings: string | null;

  @Column({ type: 'text', nullable: true })
  diagnosis: string | null;

  /** ICD-10 code typed by the doctor; only its shape is checked. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  diagnosisCode: string | null;

  @Column({ type: 'text', nullable: true })
  recommendations: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  signedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  signedById: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'signed_by_id' })
  signedBy?: User | null;

  @OneToMany(() => MedicalNoteAddendum, (a) => a.note)
  addenda?: MedicalNoteAddendum[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

/** A correction or addition to a signed note: the note itself stays as signed. */
@Entity('medical_note_addenda')
@Index('idx_medical_note_addenda_note', ['noteId', 'createdAt'])
export class MedicalNoteAddendum {
  @BranchColumn()
  branchId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  noteId: string;

  @ManyToOne(() => MedicalNote, (n) => n.addenda, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'note_id' })
  note?: MedicalNote;

  @Column({ type: 'text' })
  text: string;

  @Column('uuid')
  authorId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'author_id' })
  author?: User;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
