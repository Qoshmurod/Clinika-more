import { Check, Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { JournalColumn, JournalSource } from '../domain/journal-columns';

/** A registration journal laid out by the laboratory: which samples, which columns, under which headings. */
@Entity('lab_journals')
@Check('chk_lab_journals_source', `"source" IN ('ALL', 'PATIENT', 'SITE')`)
export class LabJournal {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Unique regardless of case (`uq_lab_journals_name`). */
  @Column({ length: 200 })
  name: string;

  @Column({ type: 'varchar', length: 10, default: 'ALL' })
  source: JournalSource;

  /** Only samples taken for these services; empty = all. */
  @Column({ type: 'uuid', array: true, default: () => "'{}'" })
  serviceIds: string[];

  @Column({ type: 'jsonb' })
  columns: JournalColumn[];

  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
