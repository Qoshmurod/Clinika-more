import { Body, Controller, Get, Header, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AnyBranch } from '../../common/branch-scope/branch.decorators';
import { AllowWithoutTwoFactor } from '../../common/decorators/allow-two-factor-setup.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { TwoFactorConfirmDto, TwoFactorEnableDto, TwoFactorStartDto } from '../two-factor/dto/two-factor.dto';
import { LOGIN_THROTTLE, SessionView, toSession } from './auth.controller';
import { AuthService } from './auth.service';
import { readRefreshCookie } from './domain/refresh-cookie';

/** The signed-in person's own authenticator app. */
@ApiTags('Two-factor sign-in')
@ApiBearerAuth()
@AnyBranch()
@Controller('auth/two-factor')
export class TwoFactorController {
  constructor(private readonly auth: AuthService) {}

  @AllowWithoutTwoFactor()
  @Get()
  status(@CurrentUser() user: AuthUser) {
    return this.auth.twoFactorStatus(user);
  }

  @AllowWithoutTwoFactor()
  @Throttle(LOGIN_THROTTLE)
  @Post('start')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'New secret with its QR code; nothing changes until /enable' })
  start(@CurrentUser() user: AuthUser, @Body() dto: TwoFactorStartDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.startTwoFactor(user, dto.password, dto.code, meta);
  }

  @AllowWithoutTwoFactor()
  @Throttle(LOGIN_THROTTLE)
  @Post('enable')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'First code of the app → connected; other sessions end, new tokens and the recovery codes come back' })
  async enable(
    @CurrentUser() user: AuthUser,
    @Body() dto: TwoFactorEnableDto,
    @ReqMeta() meta: RequestMeta,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ session: SessionView; recoveryCodes: string[] }> {
    const { session, recoveryCodes } = await this.auth.enableTwoFactor(user, dto.code, readRefreshCookie(req), meta);
    return { session: toSession(req, res, session), recoveryCodes };
  }

  @Throttle(LOGIN_THROTTLE)
  @Post('recovery-codes')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'New recovery codes; the old ones stop working' })
  recoveryCodes(@CurrentUser() user: AuthUser, @Body() dto: TwoFactorConfirmDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.renewRecoveryCodes(user, dto.password, dto.code, meta);
  }

  @Throttle(LOGIN_THROTTLE)
  @Post('disable')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Disconnect the app (refused when it is mandatory for the role)' })
  disable(@CurrentUser() user: AuthUser, @Body() dto: TwoFactorConfirmDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.disableTwoFactor(user, dto.password, dto.code, meta);
  }
}
