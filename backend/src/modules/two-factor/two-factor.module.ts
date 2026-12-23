import { Module } from '@nestjs/common';
import { TwoFactorPolicyController } from './two-factor-policy.controller';
import { TwoFactorService } from './two-factor.service';

/** The sign-in and set-up routes are in the auth module, which issues the tokens. */
@Module({
  controllers: [TwoFactorPolicyController],
  providers: [TwoFactorService],
  exports: [TwoFactorService],
})
export class TwoFactorModule {}
