import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AllowWithoutPasswordChange } from '../../common/decorators/allow-password-change.decorator';
import { AllowWithoutTwoFactor } from '../../common/decorators/allow-two-factor-setup.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AnyBranch, SystemScope } from '../../common/branch-scope/branch.decorators';
import { Public } from '../../common/decorators/public.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { durationToSeconds } from '../../common/utils/duration.util';
import { buildConfig } from '../../config/configuration';
import { AuthResult, AuthService, TwoFactorChallenge } from './auth.service';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './domain/refresh-cookie';
import { ChangePasswordDto } from './dto/change-password.dto';
import { LoginDto } from './dto/login.dto';
import { TelegramCodeDto, VerifyCodeDto } from './dto/verify-code.dto';
import { LogoutDto, RefreshTokenDto } from './dto/refresh-token.dto';

const throttle = buildConfig().throttle;
export const LOGIN_THROTTLE = { default: { limit: throttle.loginLimit, ttl: throttle.ttlSeconds * 1000 } };
const REFRESH_TTL_SECONDS = durationToSeconds(buildConfig().jwt.refreshExpiresIn);

/** Tokens as the browser gets them: the refresh token goes into the httpOnly cookie, never into the JSON body. */
export type SessionView = Omit<AuthResult, 'refreshToken'>;

export const toSession = (req: Request, res: Response, result: AuthResult): SessionView => {
  const { refreshToken, ...session } = result;
  setRefreshCookie(req, res, refreshToken, REFRESH_TTL_SECONDS);
  return session;
};

/** Cookie first; the body only for a session started before the cookie (legacy localStorage token). */
const refreshTokenOf = (req: Request, dto: RefreshTokenDto): string | undefined => readRefreshCookie(req) ?? dto.refreshToken;

@ApiTags('Auth')
@AnyBranch()
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @SystemScope()
  @Throttle(LOGIN_THROTTLE)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Login with login/password → tokens, or a challenge when the account has a second step' })
  async login(
    @Body() dto: LoginDto,
    @ReqMeta() meta: RequestMeta,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionView | TwoFactorChallenge> {
    const result = await this.auth.login(dto, meta);
    return 'twoFactorRequired' in result ? result : toSession(req, res, result);
  }

  @Public()
  @SystemScope()
  @Throttle(LOGIN_THROTTLE)
  @Post('login/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Code of the authenticator app, recovery code or Telegram code → access + refresh tokens' })
  async verify(
    @Body() dto: VerifyCodeDto,
    @ReqMeta() meta: RequestMeta,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionView> {
    return toSession(req, res, await this.auth.verifyCode(dto, meta));
  }

  @Public()
  @SystemScope()
  @Throttle(LOGIN_THROTTLE)
  @Post('login/telegram')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Super admin without the phone at hand: send a Telegram code instead of the app code' })
  telegram(@Body() dto: TelegramCodeDto, @ReqMeta() meta: RequestMeta): Promise<TwoFactorChallenge> {
    return this.auth.telegramInstead(dto.challengeId, meta);
  }

  @Public()
  @SystemScope()
  @Throttle(LOGIN_THROTTLE)
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate the refresh token (read from the httpOnly cookie) → new access token + cookie' })
  async refresh(
    @Body() dto: RefreshTokenDto,
    @ReqMeta() meta: RequestMeta,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionView> {
    const token = refreshTokenOf(req, dto);
    if (!token) throw new UnauthorizedException('No session');
    try {
      return toSession(req, res, await this.auth.refresh(token, meta));
    } catch (e) {
      clearRefreshCookie(req, res);
      throw e;
    }
  }

  @Public()
  @SystemScope()
  @Post('activity')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'User activity heartbeat (at most once a minute): keeps the session from the idle sign-out' })
  activity(@Body() dto: RefreshTokenDto, @ReqMeta() meta: RequestMeta, @Req() req: Request) {
    const token = refreshTokenOf(req, dto);
    if (!token) throw new UnauthorizedException('No session');
    return this.auth.touch(token, meta);
  }

  @ApiBearerAuth()
  @AllowWithoutPasswordChange()
  @AllowWithoutTwoFactor()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout(
    @CurrentUser() user: AuthUser,
    @Body() dto: LogoutDto,
    @ReqMeta() meta: RequestMeta,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = refreshTokenOf(req, dto);
    clearRefreshCookie(req, res);
    return this.auth.logout(user, token, meta);
  }

  @ApiBearerAuth()
  @AllowWithoutPasswordChange()
  @AllowWithoutTwoFactor()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @ApiBearerAuth()
  @AllowWithoutPasswordChange()
  @AllowWithoutTwoFactor()
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.changePassword(user, dto, meta);
  }
}
