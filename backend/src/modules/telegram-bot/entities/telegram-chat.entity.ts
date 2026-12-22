import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { bigintTransformer } from '../../../common/transformers/bigint.transformer';

export type BotLang = 'uz' | 'ru';

/**
 * A private chat with the Telegram bot. `phoneTail` is set once the user shared their own contact: from then on the
 * chat gets the results of every patient whose current phone ends with these 9 digits (no patient id is stored, so a
 * phone change in the patient card closes the old number's access).
 */
@Entity('telegram_chats')
@Index('idx_telegram_chats_phone_tail', ['phoneTail'])
export class TelegramChat {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('uq_telegram_chats_user', { unique: true })
  @Column({ type: 'bigint', transformer: bigintTransformer })
  telegramUserId: number;

  @Column({ type: 'bigint', transformer: bigintTransformer })
  chatId: number;

  @Column({ type: 'varchar', length: 64, nullable: true })
  username: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  language: BotLang | null;

  /** Verified own number, `+998…`. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 9, nullable: true })
  phoneTail: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  verifiedAt: Date | null;

  /** false after the user blocked the bot (Telegram answers 403); /start sets it back. */
  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  lastSeenAt: Date;
}
