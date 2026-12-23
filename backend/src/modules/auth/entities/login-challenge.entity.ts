import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { User } from '../../users/entities/user.entity';

/** Second step of the login: a code sent to Telegram (super admin) or a code of the person's authenticator app. */
export type LoginChallengeMethod = 'TELEGRAM' | 'APP';

/** A login that passed the password and waits for its code. */
@Entity('login_challenges')
@Index('idx_login_challenges_user', ['userId'])
export class LoginChallenge {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @Column({ type: 'varchar', length: 10, default: 'TELEGRAM' })
  method: LoginChallengeMethod;

  /** TELEGRAM only: SHA-256 of "<id>:<code>". */
  @Column({ type: 'varchar', length: 64, nullable: true })
  codeHash: string | null;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  /** Set when the code was accepted or the challenge was replaced by a newer one. */
  @Column({ type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  ip: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
