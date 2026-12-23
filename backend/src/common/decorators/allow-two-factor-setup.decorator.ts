import { SetMetadata } from '@nestjs/common';

export const ALLOW_WITHOUT_TWO_FACTOR_KEY = 'allowWithoutTwoFactor';
/** Route stays reachable while the user still has to connect an authenticator app (`mustSetupTwoFactor`). */
export const AllowWithoutTwoFactor = (): MethodDecorator & ClassDecorator => SetMetadata(ALLOW_WITHOUT_TWO_FACTOR_KEY, true);
