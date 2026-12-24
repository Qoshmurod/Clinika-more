import { BadRequestException, ForbiddenException, HttpException, HttpStatus, Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomUUID } from 'crypto';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { ERROR_CODES } from '../../common/constants/app.constants';
import { AuditAction, Role, UserStatus } from '../../common/constants/enums';
import { AuthUser, JwtAccessPayload, JwtRefreshPayload, RequestMeta } from '../../common/types/auth.types';
import { durationToSeconds } from '../../common/utils/duration.util';
import { AppConfig } from '../../config/configuration';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { BranchDirectory } from '../branches/branch-directory.service';
import { LoginHistoryService } from '../login-history/login-history.service';
import { User } from '../users/entities/user.entity';
import { UsersService, UserView } from '../users/users.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { LoginDto } from './dto/login.dto';
import { VerifyCodeDto } from './dto/verify-code.dto';
import {
  APP_CODE_LOCK,
  codeHash,
  COUNTED_FAILURES,
  LOCKOUT,
  lockedUntil,
  minutesLeft,
  newCode,
  parseCode,
  sameHash,
  TWO_FACTOR,
} from './domain/login-security';
import { LoginChallenge, LoginChallengeMethod } from './entities/login-challenge.entity';
import { CodeCheck, TwoFactorService, TwoFactorSetup, TwoFactorStatus } from '../two-factor/two-factor.service';
import { dropStaffLink } from '../staff-bot/drop-staff-link';
import { UserTwoFactor } from '../two-factor/entities/two-factor.entities';
import { TelegramNotifier } from '../../common/alert-bot/telegram-notifier';
import { RefreshToken } from './entities/refresh-token.entity';
import { PasswordService } from '../../common/security/password.service';
import { SettingsService } from '../settings/settings.service';

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: UserView;
}

/** Returned by /auth/login instead of tokens when a code is needed: from the authenticator app or from Telegram. */
export interface TwoFactorChallenge {
  twoFactorRequired: true;
  challengeId: string;
  expiresIn: number;
  method: LoginChallengeMethod;
  /** APP only: the super admin may ask for a Telegram code instead. */
  telegramAvailable: boolean;
}

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

const FAILURE = {
  NOT_FOUND: 'USER_NOT_FOUND',
  BAD_PASSWORD: 'INVALID_PASSWORD',
  INACTIVE: 'USER_INACTIVE',
  BLOCKED: 'USER_BLOCKED',
  BAD_CODE: 'INVALID_2FA_CODE',
  LOCKED: 'LOCKED',
} as const;

type StepCheck = CodeCheck | { ok: true; by: 'TELEGRAM' };

/** Ending of the audit text of a login. */
const SIGNED_IN_WITH = { APP: ' with an authenticator code', RECOVERY: ' with a recovery code', TELEGRAM: ' with a Telegram code' } as const;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly cfg: AppConfig;

  constructor(
    config: ConfigService,
    private readonly jwt: JwtService,
    private readonly passwords: PasswordService,
    private readonly usersService: UsersService,
    private readonly loginHistory: LoginHistoryService,
    private readonly audit: AuditService,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RefreshToken) private readonly tokens: Repository<RefreshToken>,
    private readonly settings: SettingsService,
    @InjectRepository(LoginChallenge) private readonly challenges: Repository<LoginChallenge>,
    private readonly telegram: TelegramNotifier,
    private readonly branches: BranchDirectory,
    private readonly twoFactor: TwoFactorService,
  ) {
    this.cfg = config.getOrThrow<AppConfig>('app');
  }

  async login(dto: LoginDto, meta: RequestMeta): Promise<AuthResult | TwoFactorChallenge> {
    const login = dto.login.toLowerCase();
    // Checked before the password, so a locked login gives nothing away and costs no hashing.
    await this.assertNotLocked(login, meta);

    const user = await this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('lower(u.login) = :login', { login })
      .getOne();

    const passwordOk = await this.passwords.verify(dto.password, user?.passwordHash);
    let failure: string | null = null;
    if (!user) failure = FAILURE.NOT_FOUND;
    else if (!passwordOk) failure = FAILURE.BAD_PASSWORD;
    else if (user.status === UserStatus.BLOCKED) failure = FAILURE.BLOCKED;
    else if (user.status !== UserStatus.ACTIVE) failure = FAILURE.INACTIVE;

    if (failure || !user) {
      await this.recordFailure(login, user ?? null, failure ?? FAILURE.NOT_FOUND, meta);
      // Deliberately generic: never reveal whether the login exists.
      if (failure === FAILURE.BLOCKED || failure === FAILURE.INACTIVE) {
        throw new UnauthorizedException('Account is disabled. Contact the administrator.');
      }
      await this.lockIfLimitReached(login, user ?? null, meta);
      throw new UnauthorizedException('Invalid login or password');
    }

    if ((await this.twoFactor.state(user)).enabled) return this.startAppChallenge(user, meta);
    if (this.telegramCodeFor(user)) return this.startChallenge(user, meta);
    return this.completeLogin(user, login, meta);
  }

  private telegramCodeFor(user: User): boolean {
    return user.role === Role.SUPER_ADMIN && this.telegram.twoFactorEnabled;
  }

  /** The super admin asks for a Telegram code instead of the app's (phone lost, clock wrong). The password was checked already. */
  async telegramInstead(challengeId: string, meta: RequestMeta): Promise<TwoFactorChallenge> {
    const found = await this.challenges.findOne({ where: { id: challengeId, method: 'APP' } });
    const open = found && !found.usedAt && found.expiresAt.getTime() > Date.now() && found.attempts < TWO_FACTOR.MAX_ATTEMPTS;
    const user = open ? await this.users.findOne({ where: { id: found.userId } }) : null;
    if (!user || user.status !== UserStatus.ACTIVE || !this.telegramCodeFor(user)) {
      throw new UnauthorizedException({ code: 'TWO_FACTOR_EXPIRED', message: 'The login code has expired. Sign in again.' });
    }
    await this.assertNotLocked(user.login.toLowerCase(), meta);
    return this.startChallenge(user, meta);
  }

  /** Second step of the login: a code of the app, a recovery code or the code from Telegram → tokens. */
  async verifyCode(dto: VerifyCodeDto, meta: RequestMeta): Promise<AuthResult> {
    const expired = () =>
      new UnauthorizedException({ code: 'TWO_FACTOR_EXPIRED', message: 'The login code has expired. Sign in again.' });
    const found = await this.challenges.findOne({ where: { id: dto.challengeId } });
    if (!found || found.usedAt || found.expiresAt.getTime() <= Date.now() || found.attempts >= TWO_FACTOR.MAX_ATTEMPTS) {
      throw expired();
    }
    const user = await this.users.findOne({ where: { id: found.userId } });
    if (!user) throw expired();
    const login = user.login.toLowerCase();
    await this.assertNotLocked(login, meta);

    // Count the try first (atomically), so parallel guesses cannot exceed the limit.
    const counted = await this.challenges
      .createQueryBuilder()
      .update()
      .set({ attempts: () => 'attempts + 1' })
      .where('id = :id AND used_at IS NULL AND attempts < :max AND expires_at > now()', {
        id: found.id,
        max: TWO_FACTOR.MAX_ATTEMPTS,
      })
      .returning(['attempts'])
      .execute();
    if (!counted.affected) throw expired();
    const attempts = Number((counted.raw as Array<{ attempts: number }>)[0]?.attempts ?? TWO_FACTOR.MAX_ATTEMPTS);

    const check = found.method === 'APP' ? await this.checkAppCode(user, dto.code) : this.checkTelegramCode(found, dto.code);
    if (!check.ok) {
      const attemptsLeft = TWO_FACTOR.MAX_ATTEMPTS - attempts;
      if (attemptsLeft <= 0) await this.challenges.update(found.id, { usedAt: new Date() });
      await this.recordFailure(login, user, FAILURE.BAD_CODE, meta);
      await this.lockIfLimitReached(login, user, meta);
      if (attemptsLeft <= 0) throw expired();
      throw new UnauthorizedException({ ...this.codeError(check), details: { attemptsLeft } });
    }

    // One use only, even if two correct requests race.
    const used = await this.challenges.update({ id: found.id, usedAt: IsNull() }, { usedAt: new Date() });
    if (!used.affected) throw expired();
    if (user.status !== UserStatus.ACTIVE) throw new UnauthorizedException('Account is disabled. Contact the administrator.');
    return this.completeLogin(user, login, meta, SIGNED_IN_WITH[check.by]);
  }

  private checkTelegramCode(challenge: LoginChallenge, input: string): StepCheck {
    const code = parseCode(input);
    return code && challenge.codeHash && sameHash(challenge.codeHash, codeHash(challenge.id, code)) ? { ok: true, by: 'TELEGRAM' } : { ok: false, reused: false };
  }

  /** After too many wrong app codes in a day only recovery codes are still accepted (see APP_CODE_LOCK). */
  private async checkAppCode(user: User, input: string): Promise<StepCheck> {
    const until = await this.appCodeLock(user);
    if (until && parseCode(input)) {
      throw new HttpException(
        {
          code: 'TWO_FACTOR_LOCKED',
          message: 'Too many wrong codes today. Use a recovery code or ask the administrator.',
          details: { retryAfterMinutes: minutesLeft(until) },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return this.twoFactor.use(user.id, input, { appCodes: !until });
  }

  private codeError(check: { reused: boolean }): { code: string; message: string } {
    return check.reused
      ? { code: 'TWO_FACTOR_REUSED', message: 'This code was already used. Wait for the next one.' }
      : { code: 'TWO_FACTOR_INVALID', message: 'Wrong login code' };
  }

  private async appCodeLock(user: User): Promise<Date | null> {
    const row = await this.users.manager.getRepository(UserTwoFactor).findOne({ where: { userId: user.id } });
    // A reset, a newly connected app or a new password starts the count again
    const since = Math.max(Date.now() - APP_CODE_LOCK.WINDOW_MINUTES * 60_000, row?.sessionsEndedAt?.getTime() ?? 0, user.passwordChangedAt?.getTime() ?? 0);
    const failures = await this.loginHistory.recentFailures({
      login: user.login.toLowerCase(),
      reasons: APP_CODE_LOCK.REASONS,
      since: new Date(since),
      limit: APP_CODE_LOCK.MAX,
    });
    return lockedUntil(failures, APP_CODE_LOCK.MAX, APP_CODE_LOCK.WINDOW_MINUTES);
  }

  private async completeLogin(user: User, login: string, meta: RequestMeta, how = ''): Promise<AuthResult> {
    if (user.branchId && !(await this.branches.byId(user.branchId))?.isActive) {
      throw new ForbiddenException({ code: ERROR_CODES.BRANCH_INACTIVE, message: 'Your branch is closed. Contact the head office.' });
    }
    const history = await this.loginHistory.record({
      userId: user.id,
      loginAttempt: login,
      success: true,
      isSuperAdmin: user.role === Role.SUPER_ADMIN,
      meta,
    });
    await this.users.update(user.id, { lastLoginAt: new Date() });
    await this.audit.log({
      userId: user.id,
      action: AuditAction.LOGIN,
      module: AUDIT_MODULES.AUTH,
      entity: 'User',
      entityId: user.id,
      description: `${user.login} logged in${how}`,
      meta,
    });
    return this.issueTokens(user.id, history.id, meta);
  }

  private async recordFailure(login: string, user: User | null, reason: string, meta: RequestMeta): Promise<void> {
    await this.loginHistory.record({
      userId: user?.id ?? null,
      loginAttempt: login,
      success: false,
      failureReason: reason,
      isSuperAdmin: user?.role === Role.SUPER_ADMIN,
      meta,
    });
    await this.audit.log({
      userId: user?.id ?? null,
      action: AuditAction.LOGIN_FAILED,
      module: AUDIT_MODULES.AUTH,
      entity: 'User',
      entityId: user?.id ?? null,
      description: `Failed login for "${login}" (${reason})`,
      meta,
    });
  }

  /** When the lock for this login ends (per IP or overall), or null. */
  private async lockFor(login: string, meta: RequestMeta): Promise<Date | null> {
    const since = new Date(Date.now() - LOCKOUT.WINDOW_MINUTES * 60_000);
    const [fromIp, overall] = await Promise.all([
      this.loginHistory.recentFailures({ login, reasons: COUNTED_FAILURES, since, ip: meta.ip, limit: LOCKOUT.MAX_PER_IP }),
      this.loginHistory.recentFailures({ login, reasons: COUNTED_FAILURES, since, limit: LOCKOUT.MAX_PER_LOGIN }),
    ]);
    const a = lockedUntil(fromIp, LOCKOUT.MAX_PER_IP);
    const b = lockedUntil(overall, LOCKOUT.MAX_PER_LOGIN);
    if (!a) return b;
    if (!b) return a;
    return a > b ? a : b;
  }

  private lockedError(until: Date): HttpException {
    return new HttpException(
      {
        code: 'LOGIN_LOCKED',
        message: 'Too many failed attempts. Try again later.',
        details: { retryAfterMinutes: minutesLeft(until) },
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  private async assertNotLocked(login: string, meta: RequestMeta): Promise<void> {
    const until = await this.lockFor(login, meta);
    if (!until) return;
    // Not counted toward the lock, so waiting the lock out is always enough.
    await this.loginHistory.record({
      userId: null,
      loginAttempt: login,
      success: false,
      failureReason: FAILURE.LOCKED,
      isSuperAdmin: false,
      meta,
    });
    throw this.lockedError(until);
  }

  /** After a counted failure: if this one reached the limit, alert the super admin (existing accounts only) and refuse. */
  private async lockIfLimitReached(login: string, user: User | null, meta: RequestMeta): Promise<void> {
    const until = await this.lockFor(login, meta);
    if (!until) return;
    if (user) {
      void this.telegram.send(
        [
          'Clinika: kirish bloklandi',
          `Login: ${user.login}`,
          `Sabab: ketma-ket noto'g'ri parol yoki kod`,
          `IP: ${meta.ip ?? "noma'lum"}`,
          `Blok ${minutesLeft(until)} daqiqa davom etadi.`,
        ].join('\n'),
      );
    }
    this.logger.warn(`Login "${login}" locked for ${minutesLeft(until)} min (ip ${meta.ip ?? '-'})`);
    throw this.lockedError(until);
  }

  private async startChallenge(user: User, meta: RequestMeta): Promise<TwoFactorChallenge> {
    // A new code replaces any earlier unused one.
    await this.challenges.update({ userId: user.id, usedAt: IsNull(), expiresAt: MoreThan(new Date()) }, { usedAt: new Date() });
    const id = randomUUID();
    const code = newCode();
    await this.challenges.insert({
      id,
      userId: user.id,
      method: 'TELEGRAM',
      codeHash: codeHash(id, code),
      expiresAt: new Date(Date.now() + TWO_FACTOR.TTL_SECONDS * 1000),
      ip: meta.ip,
    });
    const sent = await this.telegram.send(
      [
        `Clinika kirish kodi: ${code}`,
        `Login: ${user.login}`,
        `IP: ${meta.ip ?? "noma'lum"}`,
        `Kod ${TWO_FACTOR.TTL_SECONDS / 60} daqiqa amal qiladi. Siz kirmayotgan bo'lsangiz, parolni darhol almashtiring.`,
      ].join('\n'),
    );
    if (!sent) {
      await this.challenges.update(id, { usedAt: new Date() });
      throw new ServiceUnavailableException({
        code: 'TWO_FACTOR_SEND_FAILED',
        message: 'Could not send the login code to Telegram. Try again in a minute.',
      });
    }
    await this.audit.log({
      userId: user.id,
      action: AuditAction.LOGIN,
      module: AUDIT_MODULES.AUTH,
      entity: 'User',
      entityId: user.id,
      description: `${user.login}: password accepted, login code sent to Telegram`,
      meta,
    });
    return { twoFactorRequired: true, challengeId: id, expiresIn: TWO_FACTOR.TTL_SECONDS, method: 'TELEGRAM', telegramAvailable: false };
  }

  private async startAppChallenge(user: User, meta: RequestMeta): Promise<TwoFactorChallenge> {
    await this.challenges.update({ userId: user.id, usedAt: IsNull(), expiresAt: MoreThan(new Date()) }, { usedAt: new Date() });
    const id = randomUUID();
    await this.challenges.insert({
      id,
      userId: user.id,
      method: 'APP',
      codeHash: null,
      expiresAt: new Date(Date.now() + TWO_FACTOR.TTL_SECONDS * 1000),
      ip: meta.ip,
    });
    return {
      twoFactorRequired: true,
      challengeId: id,
      expiresIn: TWO_FACTOR.TTL_SECONDS,
      method: 'APP',
      telegramAvailable: this.telegramCodeFor(user),
    };
  }

  // ─── Authenticator app of the signed-in person ───

  async twoFactorStatus(authUser: AuthUser): Promise<TwoFactorStatus> {
    return this.twoFactor.status(await this.accountOf(authUser));
  }

  /** The password, and the current code when an app is already connected, so that an unattended screen is not enough. */
  async startTwoFactor(authUser: AuthUser, password: string, code: string | undefined, meta: RequestMeta): Promise<TwoFactorSetup> {
    const user = await this.reauthenticate(authUser, password, code, meta);
    return this.twoFactor.start(user);
  }

  /** Connects the app. All sessions end; this one continues with the new tokens. */
  async enableTwoFactor(
    authUser: AuthUser,
    code: string,
    refreshToken: string | undefined,
    meta: RequestMeta,
  ): Promise<{ session: AuthResult; recoveryCodes: string[] }> {
    const user = await this.accountOf(authUser);
    const current = refreshToken ? await this.tokens.findOne({ where: { tokenHash: sha256(refreshToken), userId: user.id } }) : null;
    const recoveryCodes = await this.twoFactor.enable(user, code, meta);
    return { session: await this.issueTokens(user.id, current?.loginHistoryId ?? null, meta), recoveryCodes };
  }

  async renewRecoveryCodes(authUser: AuthUser, password: string, code: string, meta: RequestMeta): Promise<{ recoveryCodes: string[] }> {
    await this.reauthenticate(authUser, password, code, meta);
    return { recoveryCodes: await this.twoFactor.newRecoveryCodes(authUser, meta) };
  }

  async disableTwoFactor(authUser: AuthUser, password: string, code: string, meta: RequestMeta): Promise<{ ok: true }> {
    const user = await this.reauthenticate(authUser, password, code, meta);
    if ((await this.twoFactor.state(user)).required && !this.telegramCodeFor(user)) {
      throw new ForbiddenException({ code: 'TWO_FACTOR_MANDATORY', message: 'Your role must use an authenticator app' });
    }
    await this.twoFactor.disable(authUser, meta);
    return { ok: true };
  }

  private async accountOf(authUser: AuthUser): Promise<User> {
    const user = await this.users.findOne({ where: { id: authUser.id } });
    if (!user) throw new UnauthorizedException();
    return user;
  }

  /**
   * Checks the password (and the second step, when connected) of a signed-in person. Wrong tries count toward the same
   * lock as the login page. Errors are never 401, which the browser takes for an ended session.
   */
  private async reauthenticate(authUser: AuthUser, password: string, code: string | undefined, meta: RequestMeta): Promise<User> {
    const user = await this.users.createQueryBuilder('u').addSelect('u.passwordHash').where('u.id = :id', { id: authUser.id }).getOne();
    if (!user) throw new UnauthorizedException();
    const login = user.login.toLowerCase();
    await this.assertNotLocked(login, meta);
    if (!(await this.passwords.verify(password, user.passwordHash))) {
      await this.recordFailure(login, user, FAILURE.BAD_PASSWORD, meta);
      await this.lockIfLimitReached(login, user, meta);
      throw new ForbiddenException({ code: 'PASSWORD_INVALID', message: 'Wrong password' });
    }
    if ((await this.twoFactor.state(user)).enabled) {
      if (!code?.trim()) throw new BadRequestException({ code: 'TWO_FACTOR_CODE_NEEDED', message: 'Enter the code of the authenticator app' });
      const check = await this.checkAppCode(user, code);
      if (!check.ok) {
        await this.recordFailure(login, user, FAILURE.BAD_CODE, meta);
        await this.lockIfLimitReached(login, user, meta);
        throw new ForbiddenException(this.codeError(check));
      }
    }
    return user;
  }

  async refresh(refreshToken: string, meta: RequestMeta): Promise<AuthResult> {
    let payload: JwtRefreshPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtRefreshPayload>(refreshToken, { secret: this.cfg.jwt.refreshSecret });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    const stored = await this.tokens.findOne({ where: { id: payload.jti } });
    if (!stored || stored.userId !== payload.sub || stored.tokenHash !== sha256(refreshToken)) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    if (stored.revokedAt) {
      // Ended by a sign-out, a reset or a new authenticator app: nothing was stolen, the session is just over.
      if (!stored.replacedById) throw new UnauthorizedException('Session ended');
      // Reuse of a rotated token → likely theft. Kill every session of this user.
      await this.revokeAll(stored.userId);
      await this.audit.log({
        userId: stored.userId,
        action: AuditAction.LOGOUT,
        module: AUDIT_MODULES.AUTH,
        entity: 'RefreshToken',
        entityId: stored.id,
        description: 'Refresh token reuse detected — all sessions revoked',
        meta,
      });
      throw new UnauthorizedException('Refresh token reuse detected');
    }
    if (stored.expiresAt.getTime() < Date.now()) throw new UnauthorizedException('Refresh token expired');

    const user = await this.users.findOne({ where: { id: stored.userId } });
    if (!user || user.status !== UserStatus.ACTIVE) {
      await this.revokeAll(stored.userId);
      throw new UnauthorizedException('User account is not active');
    }
    // A refresh is not activity: an idle session ends here, an active one keeps its last activity time
    if (user.role !== Role.KIOSK) await this.assertNotIdle(stored, meta);
    const result = await this.issueTokens(user.id, stored.loginHistoryId, meta, stored.lastActivityAt ?? stored.createdAt);
    const newJti = (this.jwt.decode<JwtRefreshPayload>(result.refreshToken)).jti;
    await this.tokens.update(stored.id, { revokedAt: new Date(), replacedById: newJti });
    return result;
  }

  async logout(user: AuthUser, refreshToken: string | undefined, meta: RequestMeta): Promise<{ ok: true }> {
    if (refreshToken) {
      const payload = this.jwt.decode<JwtRefreshPayload | null>(refreshToken);
      if (payload?.jti && payload.sub === user.id) {
        const stored = await this.tokens.findOne({ where: { id: payload.jti, userId: user.id } });
        if (stored) {
          if (!stored.revokedAt) await this.tokens.update(stored.id, { revokedAt: new Date() });
          await this.loginHistory.markLogout(stored.loginHistoryId);
        }
      }
    }
    await this.audit.log({
      userId: user.id,
      action: AuditAction.LOGOUT,
      module: AUDIT_MODULES.AUTH,
      entity: 'User',
      entityId: user.id,
      description: `${user.login} logged out`,
      meta,
    });
    return { ok: true };
  }

  async changePassword(authUser: AuthUser, dto: ChangePasswordDto, meta: RequestMeta): Promise<{ ok: true }> {
    const user = await this.users.createQueryBuilder('u').addSelect('u.passwordHash').where('u.id = :id', { id: authUser.id }).getOne();
    if (!user) throw new UnauthorizedException();
    if (!(await this.passwords.verify(dto.oldPassword, user.passwordHash))) {
      throw new ForbiddenException('Old password is incorrect');
    }
    if (dto.oldPassword === dto.newPassword) throw new ForbiddenException('New password must differ from the old one');
    await this.users.update(user.id, {
      passwordHash: await this.passwords.hash(dto.newPassword),
      mustChangePassword: false,
      passwordChangedAt: new Date(),
    });
    // Other sessions are revoked; the current access token stays valid until expiry.
    await this.revokeAll(user.id);
    await this.audit.log({
      userId: user.id,
      action: AuditAction.PASSWORD_CHANGE,
      module: AUDIT_MODULES.AUTH,
      entity: 'User',
      entityId: user.id,
      description: `${user.login} changed password`,
      meta,
    });
    return { ok: true };
  }

  /** User-activity heartbeat: moves the session's last activity forward. An idle or ended session is refused. */
  async touch(refreshToken: string, meta: RequestMeta): Promise<{ ok: true }> {
    let payload: JwtRefreshPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtRefreshPayload>(refreshToken, { secret: this.cfg.jwt.refreshSecret });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    let stored = await this.tokens.findOne({ where: { id: payload.jti } });
    if (!stored || stored.userId !== payload.sub || stored.tokenHash !== sha256(refreshToken)) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    // Rotated a moment ago by a concurrent refresh: the activity belongs to its successor (no reuse alarm here)
    if (stored.revokedAt && stored.replacedById) {
      const next = await this.tokens.findOne({ where: { id: stored.replacedById } });
      if (next && !next.revokedAt) stored = next;
    }
    if (stored.revokedAt) throw new UnauthorizedException('Session ended');
    await this.assertNotIdle(stored, meta);
    await this.tokens.update(stored.id, { lastActivityAt: new Date() });
    return { ok: true };
  }

  /** Ends the session (revoke + login history + audit) when its user was idle longer than the setting allows. */
  private async assertNotIdle(stored: RefreshToken, meta: RequestMeta): Promise<void> {
    const minutes = Number((await this.settings.getAll()).idleTimeoutMinutes ?? 0);
    if (!minutes || minutes <= 0) return;
    const last = (stored.lastActivityAt ?? stored.createdAt).getTime();
    if (Date.now() - last <= minutes * 60_000) return;
    await this.tokens.update(stored.id, { revokedAt: new Date() });
    await this.loginHistory.markLogout(stored.loginHistoryId);
    await this.audit.log({
      userId: stored.userId,
      action: AuditAction.LOGOUT,
      module: AUDIT_MODULES.AUTH,
      entity: 'RefreshToken',
      entityId: stored.id,
      description: `Session ended after ${minutes} min of inactivity`,
      meta,
    });
    throw new UnauthorizedException('Session expired due to inactivity');
  }

  async revokeAll(userId: string): Promise<void> {
    await this.tokens.update({ userId, revokedAt: IsNull() }, { revokedAt: new Date() });
    await dropStaffLink(this.tokens.manager, userId);
  }

  me(userId: string): Promise<UserView> {
    return this.usersService.findOne(userId);
  }

  private async issueTokens(
    userId: string,
    loginHistoryId: string | null,
    meta: RequestMeta,
    lastActivityAt: Date = new Date(),
  ): Promise<AuthResult> {
    const user = await this.usersService.findOne(userId);
    const accessPayload: JwtAccessPayload = { sub: user.id, role: user.role, login: user.login, issuedAt: Date.now() };
    const expiresIn = durationToSeconds(this.cfg.jwt.expiresIn);
    const refreshTtl = durationToSeconds(this.cfg.jwt.refreshExpiresIn);
    const jti = randomUUID();
    const accessToken = await this.jwt.signAsync(accessPayload, { expiresIn });
    const refreshPayload: JwtRefreshPayload = { sub: user.id, jti };
    const refreshToken = await this.jwt.signAsync(refreshPayload, { secret: this.cfg.jwt.refreshSecret, expiresIn: refreshTtl });
    await this.tokens.insert({
      id: jti,
      userId: user.id,
      tokenHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + refreshTtl * 1000),
      loginHistoryId,
      ip: meta.ip,
      userAgent: meta.userAgent,
      lastActivityAt,
    });
    return { accessToken, refreshToken, expiresIn, user };
  }

}
