import { EntityManager } from 'typeorm';
import { dropStaffLink } from '../staff-bot/drop-staff-link';

/** Ends every session at once: refresh tokens are revoked and access tokens issued so far stop working. */
export async function endSessions(manager: EntityManager, userId: string): Promise<void> {
  await manager.query(
    `INSERT INTO user_two_factor (user_id, sessions_ended_at) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET sessions_ended_at = EXCLUDED.sessions_ended_at`,
    [userId, new Date()],
  );
  await manager.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
  await dropStaffLink(manager, userId);
}

/** Disconnects the authenticator app and drops the recovery codes. */
export async function clearTwoFactor(manager: EntityManager, userId: string): Promise<void> {
  await manager.query(
    `UPDATE user_two_factor SET secret = NULL, enabled_at = NULL, last_used_step = NULL, pending_secret = NULL, pending_at = NULL
     WHERE user_id = $1`,
    [userId],
  );
  await manager.query('DELETE FROM user_recovery_codes WHERE user_id = $1', [userId]);
  await manager.query('UPDATE login_challenges SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [userId]);
}
