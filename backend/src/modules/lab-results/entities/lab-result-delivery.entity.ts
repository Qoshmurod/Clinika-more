import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { TelegramChat } from '../../telegram-bot/entities/telegram-chat.entity';
import { LabResult } from './lab-result.entity';

/** One result sent to one Telegram chat — the unique pair keeps a result from being sent to a chat twice. */
@Entity('lab_result_deliveries')
@Index('uq_lab_result_deliveries_pair', ['labResultId', 'telegramChatId'], { unique: true })
@Index('idx_lab_result_deliveries_chat', ['telegramChatId'])
export class LabResultDelivery {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  labResultId: string;

  @ManyToOne(() => LabResult, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'lab_result_id' })
  labResult?: LabResult;

  @Column('uuid')
  telegramChatId: string;

  @ManyToOne(() => TelegramChat, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'telegram_chat_id' })
  telegramChat?: TelegramChat;

  /** Sent message ids — needed to take the message back when the result is deleted. */
  @Column({ type: 'int', array: true, default: () => "'{}'" })
  messageIds: number[];

  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  error: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
