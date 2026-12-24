import { EntityManager } from 'typeorm';

/** The bot stops answering this employee: called wherever all their sessions end (blocked, password changed or reset, 2FA reset). */
export async function dropStaffLink(manager: EntityManager, userId: string): Promise<void> {
  await manager.query('DELETE FROM staff_telegram_codes WHERE user_id = $1', [userId]);
  await manager.query('DELETE FROM staff_telegram_links WHERE user_id = $1', [userId]);
}
