import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import { Role } from '../../../common/constants/enums';
import { CustomRole } from '../../roles/entities/role.entity';
import { User } from '../../users/entities/user.entity';

/** Authenticator app of an account. The row stays after a reset, because it also keeps `sessionsEndedAt`. */
@Entity('user_two_factor')
export class UserTwoFactor {
  @PrimaryColumn('uuid')
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  /** Encrypted (SecretBox). Set together with `enabledAt`. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  secret: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  enabledAt: Date | null;

  /** Time step of the last accepted code: that code and older ones are refused. */
  @Column({ type: 'int', nullable: true })
  lastUsedStep: number | null;

  /** Encrypted secret shown to the person but not confirmed with a code yet. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  pendingSecret: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  pendingAt: Date | null;

  /** Access tokens issued before this moment are refused. */
  @Column({ type: 'timestamptz', nullable: true })
  sessionsEndedAt: Date | null;
}

/** One-time code for a lost phone. Only its hash is kept. */
@Entity('user_recovery_codes')
@Index('uq_user_recovery_codes_hash', ['userId', 'codeHash'], { unique: true })
export class UserRecoveryCode {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @Column({ length: 64 })
  codeHash: string;

  @Column({ type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

/** Who must use an authenticator app: a whole account type or a permission role. No rows = nobody must. */
@Entity('two_factor_requirements')
export class TwoFactorRequirement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'enum', enum: Role, enumName: 'user_role', nullable: true })
  accountType: Role | null;

  @Column({ type: 'uuid', nullable: true })
  roleId: string | null;

  @ManyToOne(() => CustomRole, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'role_id' })
  role?: CustomRole | null;
}
