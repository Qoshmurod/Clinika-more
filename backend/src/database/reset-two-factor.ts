import { AppDataSource } from './data-source';
import { AuditAction } from '../common/constants/enums';
import { AUDIT_MODULES } from '../modules/audit/audit.constants';
import { AuditLog } from '../modules/audit/entities/audit-log.entity';
import { clearTwoFactor, endSessions } from '../modules/two-factor/clear-two-factor';
import { User } from '../modules/users/entities/user.entity';

/**
 * Last resort on the server, when the only super admin lost the phone and the recovery codes:
 *   docker compose exec backend node dist/database/reset-two-factor.js <login>
 */
const main = async (): Promise<void> => {
  const login = process.argv[2]?.trim().toLowerCase();
  if (!login) throw new Error('Usage: node dist/database/reset-two-factor.js <login>');
  await AppDataSource.initialize();
  try {
    await AppDataSource.transaction(async (manager) => {
      const user = await manager.getRepository(User).createQueryBuilder('u').where('lower(u.login) = :login', { login }).getOne();
      if (!user) throw new Error(`No account with the login "${login}"`);
      await clearTwoFactor(manager, user.id);
      await endSessions(manager, user.id);
      await manager.getRepository(AuditLog).insert({
        userId: null,
        action: AuditAction.DELETE,
        module: AUDIT_MODULES.AUTH,
        entity: 'TwoFactor',
        entityId: user.id,
        description: `${user.login}: authenticator app was reset on the server`,
      });
    });
    console.log(`Done: "${login}" signs in with the password only. Connect the app again after signing in.`);
  } finally {
    await AppDataSource.destroy();
  }
};

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
