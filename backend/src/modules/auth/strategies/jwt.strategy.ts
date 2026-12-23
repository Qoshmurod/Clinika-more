import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { InjectRepository } from '@nestjs/typeorm';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Repository } from 'typeorm';
import { runAsSystem } from '../../../common/branch-scope/branch-scope';
import { Role, UserStatus } from '../../../common/constants/enums';
import { AuthUser, JwtAccessPayload } from '../../../common/types/auth.types';
import { TelegramNotifier } from '../../../common/notifications/telegram-notifier';
import { AppConfig } from '../../../config/configuration';
import { resolveUserAccess, USER_ACCESS_RELATIONS } from '../../permissions/user-access';
import { issuedBefore, loadTwoFactorState } from '../../two-factor/two-factor-state';
import { User } from '../../users/entities/user.entity';

/**
 * Validates the access token AND re-loads the user on every request, so a
 * deactivated/blocked user or a role / permission change takes effect immediately.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly telegram: TelegramNotifier,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<AppConfig>('app').jwt.secret,
    });
  }

  /** The branch of the request is not known yet — it follows from this very user. */
  validate(payload: JwtAccessPayload): Promise<AuthUser> {
    return runAsSystem(() => this.load(payload));
  }

  private async load(payload: JwtAccessPayload): Promise<AuthUser> {
    const user = await this.users.findOne({ where: { id: payload.sub }, relations: { doctor: true, ...USER_ACCESS_RELATIONS } });
    if (!user) throw new UnauthorizedException('User no longer exists');
    if (user.status !== UserStatus.ACTIVE) throw new UnauthorizedException('User account is not active');
    const twoFactor = await loadTwoFactorState(this.users.manager, user, this.telegram.twoFactorEnabled);
    if (issuedBefore(payload, twoFactor.sessionsEndedAt)) throw new UnauthorizedException('Session ended');
    const access = await resolveUserAccess(this.users.manager, user);
    return {
      id: user.id,
      login: user.login,
      role: user.role,
      firstName: user.firstName,
      lastName: user.lastName,
      mustChangePassword: user.mustChangePassword,
      mustSetupTwoFactor: twoFactor.setupRequired,
      doctorId: user.doctor?.id ?? null,
      branchId: user.branchId,
      isSuperAdmin: user.role === Role.SUPER_ADMIN,
      permissions: access.permissions,
      grantable: access.grantable,
      roleId: user.roleId,
      roleName: access.roleName,
      paymentDepartments: [...new Set([...access.roleDepartmentIds, ...access.departmentIds])],
    };
  }
}
