import { Column, CreateDateColumn, Entity, Index, JoinColumn, OneToOne, PrimaryColumn } from 'typeorm';
import { bigintTransformer } from '../../../common/transformers/bigint.transformer';
import type { BotLang } from '../../patient-bot/entities/telegram-chat.entity';
import { User } from '../../users/entities/user.entity';

/** An employee's own Telegram account, connected from their profile. One account to one employee, both ways. */
@Entity('staff_telegram_links')
export class StaffTelegramLink {
  @PrimaryColumn('uuid')
  userId: string;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @Index('uq_staff_telegram_links_telegram', { unique: true })
  @Column({ type: 'bigint', transformer: bigintTransformer })
  telegramUserId: number;

  @Column({ type: 'bigint', transformer: bigintTransformer })
  chatId: number;

  @Column({ type: 'varchar', length: 64, nullable: true })
  username: string | null;

  @Column({ type: 'varchar', length: 5, default: 'uz' })
  language: BotLang;

  /** Messages the bot sends by itself: critical results and the evening report. */
  @Column({ default: true })
  notify: boolean;

  /** The day whose evening report was already sent. */
  @Column({ type: 'date', nullable: true })
  lastReportOn: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  linkedAt: Date;
}

/** One-time code of the "connect" link; only its hash is stored. A new link replaces the previous one. */
@Entity('staff_telegram_codes')
export class StaffTelegramCode {
  @PrimaryColumn('uuid')
  userId: string;

  @Index('uq_staff_telegram_codes_hash', { unique: true })
  @Column({ type: 'varchar', length: 64 })
  codeHash: string;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;
}
