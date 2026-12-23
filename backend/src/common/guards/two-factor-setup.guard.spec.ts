import { Reflector } from '@nestjs/core';
import { TwoFactorPolicyController } from '../../modules/two-factor/two-factor-policy.controller';
import { AuthController } from '../../modules/auth/auth.controller';
import { TwoFactorController } from '../../modules/auth/two-factor.controller';
import { TwoFactorSetupGuard } from './two-factor-setup.guard';

const guard = new TwoFactorSetupGuard(new Reflector());
const allowed = (cls: { prototype: object }, method: string, mustSetupTwoFactor = true): boolean => {
  const context = {
    getClass: () => cls,
    getHandler: () => (cls.prototype as Record<string, unknown>)[method],
    switchToHttp: () => ({ getRequest: () => ({ user: { mustSetupTwoFactor } }) }),
  };
  try {
    return guard.canActivate(context as never);
  } catch {
    return false;
  }
};

describe('TwoFactorSetupGuard', () => {
  it.each(['logout', 'me', 'changePassword', 'login', 'refresh'])('auth %s stays open', (method) => expect(allowed(AuthController, method)).toBe(true));
  it.each(['status', 'start', 'enable'])('set-up %s stays open', (method) => expect(allowed(TwoFactorController, method)).toBe(true));
  it.each(['recoveryCodes', 'disable'])('%s is closed', (method) => expect(allowed(TwoFactorController, method)).toBe(false));
  it('everything else is closed until the app is connected', () => {
    expect(allowed(TwoFactorPolicyController, 'set')).toBe(false);
    expect(allowed(TwoFactorPolicyController, 'set', false)).toBe(true);
  });
});
