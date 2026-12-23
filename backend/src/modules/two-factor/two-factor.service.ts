import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import * as QRCode from 'qrcode';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { AuditAction, Role, UserStatus } from '../../common/constants/enums';
import { TelegramNotifier } from '../../common/notifications/telegram-notifier';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AppConfig } from '../../config/configuration';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { parseCode } from '../auth/domain/login-security';
import { RealtimeService } from '../realtime/realtime.service';
import { CustomRole } from '../roles/entities/role.entity';
import { SettingsService } from '../settings/settings.service';
import { User } from '../users/entities/user.entity';
import { clearTwoFactor, endSessions } from './clear-two-factor';
import { formatRecoveryCode, newRecoveryCodes, parseRecoveryCode, recoveryCodeHash } from './domain/recovery-codes';
import { SecretBox } from './domain/secret-box';
import { clockDrift, matchStep, newSecret, otpauthUri, toBase32, TOTP } from './domain/totp';
import { PolicyAccountType, TwoFactorPolicyDto } from './dto/two-factor.dto';
import { TwoFactorRequirement, UserRecoveryCode, UserTwoFactor } from './entities/two-factor.entities';
import { loadTwoFactorState, TwoFactorState, usesTwoFactor } from './two-factor-state';

/** The shown QR code must be confirmed within this time. */
const SETUP_MINUTES = 15;

export type SecondStep = 'APP' | 'RECOVERY';
export type CodeCheck = { ok: true; by: SecondStep } | { ok: false; reused: boolean };

export interface TwoFactorStatus {
  /** False for the kiosk account. */
  available: boolean;
  enabled: boolean;
  enabledAt: Date | null;
  required: boolean;
  setupRequired: boolean;
  recoveryCodesLeft: number;
}

export interface TwoFactorSetup {
  /** For typing by hand, in groups of four. */
  key: string;
  uri: string;
  /** PNG data URL, drawn on this server. */
  qr: string;
  expiresInMinutes: number;
}

export interface TwoFactorPolicy {
  accountTypes: PolicyAccountType[];
  roleIds: string[];
  /** Active accounts by type and role, and how many of them have an app. */
  coverage: { accountType: PolicyAccountType; roleId: string | null; total: number; enabled: number }[];
  serverTime: string;
}

@Injectable()
export class TwoFactorService {
  private readonly logger = new Logger(TwoFactorService.name);
  private readonly box: SecretBox;

  constructor(
    config: ConfigService,
    @InjectDataSource() private readonly db: DataSource,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly telegram: TelegramNotifier,
    private readonly realtime: RealtimeService,
  ) {
    const app = config.getOrThrow<AppConfig>('app');
    this.box = new SecretBox([app.twoFactorKey, app.jwt.refreshSecret]);
  }

  state(user: Pick<User, 'id' | 'role' | 'roleId'>): Promise<TwoFactorState> {
    return loadTwoFactorState(this.db.manager, user, this.telegram.twoFactorEnabled);
  }

  async status(user: Pick<User, 'id' | 'role' | 'roleId'>): Promise<TwoFactorStatus> {
    const state = await this.state(user);
    const row = state.enabled ? await this.db.getRepository(UserTwoFactor).findOne({ where: { userId: user.id } }) : null;
    return {
      available: usesTwoFactor(user.role),
      enabled: state.enabled,
      enabledAt: row?.enabledAt ?? null,
      required: state.required,
      setupRequired: state.setupRequired,
      recoveryCodesLeft: state.enabled ? await this.recoveryCodesLeft(user.id) : 0,
    };
  }

  private recoveryCodesLeft(userId: string): Promise<number> {
    return this.db.getRepository(UserRecoveryCode).count({ where: { userId, usedAt: IsNull() } });
  }

  /** A new secret for the app. A connected app keeps working until the new one is confirmed with a code. */
  async start(user: Pick<User, 'id' | 'login' | 'role'>): Promise<TwoFactorSetup> {
    if (!usesTwoFactor(user.role)) throw new ForbiddenException('The kiosk account does not use a login code');
    const secret = newSecret();
    await this.db
      .getRepository(UserTwoFactor)
      .upsert({ userId: user.id, pendingSecret: this.box.seal(secret, user.id), pendingAt: new Date() }, ['userId']);
    const uri = otpauthUri(secret, (await this.settings.getAll()).hospitalName, user.login);
    return {
      key: (toBase32(secret).match(/.{1,4}/g) ?? []).join(' '),
      uri,
      qr: await QRCode.toDataURL(uri, { errorCorrectionLevel: 'M', margin: 2, width: 320 }),
      expiresInMinutes: SETUP_MINUTES,
    };
  }

  /** Connects the app shown by `start` after its first code, ends all sessions and returns the recovery codes. */
  async enable(user: Pick<User, 'id' | 'login' | 'role'>, input: string, meta: RequestMeta): Promise<string[]> {
    if (!usesTwoFactor(user.role)) throw new ForbiddenException('The kiosk account does not use a login code');
    return this.db.transaction(async (manager) => {
      const repo = manager.getRepository(UserTwoFactor);
      const row = await repo.findOne({ where: { userId: user.id }, lock: { mode: 'pessimistic_write' } });
      const fresh = !!row?.pendingAt && Date.now() - row.pendingAt.getTime() < SETUP_MINUTES * 60_000;
      const secret = fresh && row.pendingSecret ? this.box.open(row.pendingSecret, user.id) : null;
      if (!row || !secret) {
        throw new BadRequestException({ code: 'TWO_FACTOR_SETUP_EXPIRED', message: 'The QR code has expired. Start again.' });
      }
      const code = parseCode(input);
      const step = code ? matchStep(secret, code) : null;
      if (step === null) {
        const minutes = code ? clockDrift(secret, code) : null;
        if (minutes !== null) {
          this.logger.warn(`Authenticator set-up of ${user.login}: the phone and the server clock differ by about ${minutes} min`);
          throw new BadRequestException({
            code: 'TWO_FACTOR_CLOCK',
            message: 'The clock of the phone and of the server differ',
            details: { minutes, serverTime: new Date().toISOString() },
          });
        }
        throw new BadRequestException({ code: 'TWO_FACTOR_INVALID', message: 'Wrong login code' });
      }
      const replaced = !!row.enabledAt;
      await repo.update(user.id, {
        secret: row.pendingSecret,
        enabledAt: new Date(),
        lastUsedStep: step,
        pendingSecret: null,
        pendingAt: null,
      });
      const codes = await this.replaceRecoveryCodes(manager, user.id);
      await endSessions(manager, user.id);
      await this.log(manager, user.id, user, AuditAction.CREATE, replaced ? 'connected another authenticator app' : 'connected an authenticator app', meta);
      return codes;
    });
  }

  /**
   * Checks a code of the app or a recovery code and uses it up: neither works twice, even when two requests race.
   * `appCodes: false` accepts recovery codes only.
   */
  async use(userId: string, input: string, { appCodes = true }: { appCodes?: boolean } = {}): Promise<CodeCheck> {
    const wrong: CodeCheck = { ok: false, reused: false };
    const recovery = parseRecoveryCode(input);
    if (recovery) {
      const used = await this.db
        .getRepository(UserRecoveryCode)
        .update({ userId, codeHash: recoveryCodeHash(userId, recovery), usedAt: IsNull() }, { usedAt: new Date() });
      return used.affected ? { ok: true, by: 'RECOVERY' } : wrong;
    }
    const code = appCodes ? parseCode(input) : null;
    if (!code) return wrong;
    const row = await this.db.getRepository(UserTwoFactor).findOne({ where: { userId } });
    if (!row?.secret) return wrong;
    const secret = this.box.open(row.secret, userId);
    if (!secret) {
      this.logger.error(`The authenticator secret of user ${userId} cannot be decrypted: was TWO_FACTOR_ENCRYPTION_KEY or JWT_REFRESH_SECRET replaced?`);
      return wrong;
    }
    const step = matchStep(secret, code);
    if (step === null) {
      const minutes = clockDrift(secret, code);
      // Only in the server log: telling the client would confirm a guessed code
      if (minutes !== null) this.logger.warn(`Login code of user ${userId} fits a clock ${minutes} min away: check the server time`);
      return wrong;
    }
    // A stored step further ahead than the window allows was written while the server clock ran fast; it must not lock
    // the person out after the clock is put right.
    const taken = await this.db
      .createQueryBuilder()
      .update(UserTwoFactor)
      .set({ lastUsedStep: step })
      .where('user_id = :userId AND secret = :secret', { userId, secret: row.secret })
      .andWhere('(last_used_step IS NULL OR last_used_step < :step OR last_used_step > :ahead)', { step, ahead: step + 2 * TOTP.WINDOW })
      .execute();
    return taken.affected ? { ok: true, by: 'APP' } : { ok: false, reused: true };
  }

  async newRecoveryCodes(user: AuthUser, meta: RequestMeta): Promise<string[]> {
    return this.db.transaction(async (manager) => {
      const row = await manager.getRepository(UserTwoFactor).findOne({ where: { userId: user.id }, lock: { mode: 'pessimistic_write' } });
      if (!row?.enabledAt) throw new ConflictException('No authenticator app is connected');
      const codes = await this.replaceRecoveryCodes(manager, user.id);
      await this.log(manager, user.id, user, AuditAction.UPDATE, 'made new recovery codes', meta);
      return codes;
    });
  }

  async disable(user: AuthUser, meta: RequestMeta): Promise<void> {
    await this.db.transaction(async (manager) => {
      await clearTwoFactor(manager, user.id);
      await this.log(manager, user.id, user, AuditAction.DELETE, 'disconnected the authenticator app', meta);
    });
  }

  /** For a lost phone: the person signs in with the password again. Ends all their sessions. */
  async reset(id: string, actor: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    // The route is super-admin-only already; checked again so no future decorator change can open it.
    if (!actor.isSuperAdmin) throw new ForbiddenException('Only a super admin can reset the authenticator app');
    // Otherwise a stolen session of an administrator could drop the second step without a code.
    if (id === actor.id) throw new ForbiddenException('Disconnect your own authenticator app in your profile');
    const user = await this.db.getRepository(User).findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    await this.db.transaction(async (manager) => {
      const row = await manager.getRepository(UserTwoFactor).findOne({ where: { userId: id }, lock: { mode: 'pessimistic_write' } });
      if (!row?.enabledAt) throw new ConflictException('No authenticator app is connected');
      await clearTwoFactor(manager, id);
      await endSessions(manager, id);
      await this.log(manager, actor.id, user, AuditAction.DELETE, `authenticator app was reset by ${actor.login}`, meta);
    });
    this.realtime.userSignedOut(id);
    void this.telegram.send(
      ['Clinika: ikki bosqichli kirish bekor qilindi', `Login: ${user.login}`, `Kim: ${actor.login}`, `IP: ${meta.ip ?? "noma'lum"}`].join('\n'),
    );
    return { ok: true };
  }

  async policy(): Promise<TwoFactorPolicy> {
    const rows = await this.db.getRepository(TwoFactorRequirement).find();
    const coverage: { accountType: PolicyAccountType; roleId: string | null; total: number; enabled: number }[] = await this.db.query(
      `SELECT u.role AS "accountType", u.role_id AS "roleId", count(*)::int AS total, count(tf.enabled_at)::int AS enabled
       FROM users u LEFT JOIN user_two_factor tf ON tf.user_id = u.id
       WHERE u.status = $1 AND u.role <> $2 GROUP BY u.role, u.role_id`,
      [UserStatus.ACTIVE, Role.KIOSK],
    );
    return {
      accountTypes: rows.flatMap((r) => (r.accountType ? [r.accountType as PolicyAccountType] : [])).sort(),
      roleIds: rows.flatMap((r) => (r.roleId ? [r.roleId] : [])).sort(),
      coverage,
      serverTime: new Date().toISOString(),
    };
  }

  async setPolicy(dto: TwoFactorPolicyDto, actor: AuthUser, meta: RequestMeta): Promise<TwoFactorPolicy> {
    if (dto.roleIds.length) {
      const known = await this.db.getRepository(CustomRole).count({ where: { id: In(dto.roleIds) } });
      if (known !== dto.roleIds.length) throw new NotFoundException('Role not found');
    }
    const { accountTypes, roleIds } = await this.policy();
    const before = { accountTypes, roleIds };
    const after = { accountTypes: [...dto.accountTypes].sort(), roleIds: [...dto.roleIds].sort() };
    if (JSON.stringify(before) === JSON.stringify(after)) return this.policy();
    await this.db.transaction(async (manager) => {
      const repo = manager.getRepository(TwoFactorRequirement);
      await repo.createQueryBuilder().delete().execute();
      await repo.insert([
        ...after.accountTypes.map((accountType) => ({ accountType, roleId: null })),
        ...after.roleIds.map((roleId) => ({ accountType: null, roleId })),
      ]);
      await this.audit.log(
        {
          userId: actor.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.AUTH,
          entity: 'TwoFactorPolicy',
          entityId: null,
          oldValue: before,
          newValue: after,
          description: 'Changed who must use an authenticator app',
          meta,
        },
        manager,
      );
    });
    // Open screens of people who must set the app up first stop getting live data (and get it back when the rule goes).
    const affected: { id: string }[] = await this.db.query(
      `SELECT u.id FROM users u LEFT JOIN user_two_factor tf ON tf.user_id = u.id
       WHERE u.status = $1 AND tf.enabled_at IS NULL
         AND (u.role::text = ANY($2::text[]) OR u.role_id = ANY($3::uuid[]))`,
      [UserStatus.ACTIVE, [...before.accountTypes, ...after.accountTypes], [...before.roleIds, ...after.roleIds]],
    );
    await this.realtime.usersChanged(affected.map((u) => u.id));
    return this.policy();
  }

  private async replaceRecoveryCodes(manager: EntityManager, userId: string): Promise<string[]> {
    const codes = newRecoveryCodes();
    const repo = manager.getRepository(UserRecoveryCode);
    await repo.delete({ userId });
    await repo.insert(codes.map((code) => ({ userId, codeHash: recoveryCodeHash(userId, code) })));
    return codes.map(formatRecoveryCode);
  }

  private log(manager: EntityManager, actorId: string, user: Pick<User, 'id' | 'login'>, action: AuditAction, what: string, meta: RequestMeta) {
    return this.audit.log(
      { userId: actorId, action, module: AUDIT_MODULES.AUTH, entity: 'TwoFactor', entityId: user.id, description: `${user.login}: ${what}`, meta },
      manager,
    );
  }
}
