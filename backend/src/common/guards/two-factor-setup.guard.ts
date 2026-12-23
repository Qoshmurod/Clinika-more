import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { ERROR_CODES } from '../constants/app.constants';
import { ALLOW_WITHOUT_TWO_FACTOR_KEY } from '../decorators/allow-two-factor-setup.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AuthUser } from '../types/auth.types';

/** Blocks everything except the set-up itself for an account that must use an authenticator app and has none yet. */
@Injectable()
export class TwoFactorSetupGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;
    if (this.reflector.getAllAndOverride<boolean>(ALLOW_WITHOUT_TWO_FACTOR_KEY, targets)) return true;
    const user = context.switchToHttp().getRequest<Request & { user?: AuthUser }>().user;
    if (user?.mustSetupTwoFactor) {
      throw new ForbiddenException({
        code: ERROR_CODES.TWO_FACTOR_SETUP_REQUIRED,
        message: 'Connect an authenticator app before using the system',
      });
    }
    return true;
  }
}
