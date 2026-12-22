import { Check, Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { LabResult } from '../../lab-results/entities/lab-result.entity';
import { Patient } from '../../patients/entities/patient.entity';
import { TelegramChat } from '../../telegram-bot/entities/telegram-chat.entity';

/**
 * A rating request sent by the patient bot after a result, and the patient's answer (1-5 stars, optional comment).
 * `rating` stays null until the patient presses a star.
 */
@Entity('patient_feedback')
@Unique('uq_patient_feedback_result_chat', ['labResultId', 'telegramChatId'])
@Check('chk_patient_feedback_rating', '"rating" IS NULL OR "rating" BETWEEN 1 AND 5')
@Index('idx_patient_feedback_chat_asked', ['telegramChatId', 'askedAt'])
@Index('idx_patient_feedback_rated', ['ratedAt'])
export class PatientFeedback {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  labResultId: string | null;

  @ManyToOne(() => LabResult, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'lab_result_id' })
  labResult?: LabResult | null;

  /** Snapshot of the result title (the result may be deleted later). */
  @Column({ type: 'varchar', length: 200, nullable: true })
  resultTitle: string | null;

  @Column({ type: 'uuid', nullable: true })
  patientId: string | null;

  @ManyToOne(() => Patient, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'patient_id' })
  patient?: Patient | null;

  @Column({ type: 'uuid', nullable: true })
  telegramChatId: string | null;

  @ManyToOne(() => TelegramChat, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'telegram_chat_id' })
  telegramChat?: TelegramChat | null;

  @Column({ type: 'smallint', nullable: true })
  rating: number | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  comment: string | null;

  @Column({ type: 'timestamptz' })
  askedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  ratedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  commentedAt: Date | null;
}
