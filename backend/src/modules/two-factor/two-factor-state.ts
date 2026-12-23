import { EntityManager } from 'typeorm';
import { Role } from '../../common/constants/enums';
import { JwtAccessPayload } from '../../common/types/auth.types';

export interface TwoFactorState {
  /** An authenticator app is connected: every sign-in asks for its code. */
  enabled: boolean;
  /** An administrator made it mandatory for this account's type or role. */
  required: boolean;
  /** Mandatory, but the account has no second step yet: nothing but the set-up is open. */
  setupRequired: boolean;
  sessionsEndedAt: Date | null;
}

/** The kiosk works unattended, so it is never asked for a code (the TV screen has no account at all). */
export const usesTwoFactor = (role: Role): boolean => role !== Role.KIOSK;

/** `telegramCode`: the super admin's sign-in code in Telegram is on; it is a second step of its own. */
export async function loadTwoFactorState(
  manager: EntityManager,
  user: { id: string; role: Role; roleId: string | null },
  telegramCode: boolean,
): Promise<TwoFactorState> {
  const [row]: { enabled_at: Date | null; sessions_ended_at: Date | null; required: boolean }[] = await manager.query(
    `SELECT tf.enabled_at, tf.sessions_ended_at,
            EXISTS (SELECT 1 FROM two_factor_requirements r WHERE r.account_type = $2::user_role OR r.role_id = $3::uuid) AS required
     FROM (SELECT $1::uuid AS id) u LEFT JOIN user_two_factor tf ON tf.user_id = u.id`,
    [user.id, user.role, user.roleId],
  );
  const applies = usesTwoFactor(user.role);
  const enabled = applies && !!row.enabled_at;
  const required = applies && row.required;
  const telegram = user.role === Role.SUPER_ADMIN && telegramCode;
  return { enabled, required, setupRequired: required && !enabled && !telegram, sessionsEndedAt: row.sessions_ended_at };
}

/** The token was issued before the account's sessions were ended. Tokens of older versions carry whole seconds only. */
export const issuedBefore = (payload: Pick<JwtAccessPayload, 'iat' | 'issuedAt'>, endedAt: Date | null): boolean =>
  !!endedAt && (payload.issuedAt ?? (payload.iat ?? 0) * 1000) < endedAt.getTime();
