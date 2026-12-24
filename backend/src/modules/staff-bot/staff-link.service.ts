import { createHash, randomBytes } from 'crypto';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { BranchScope } from '../../common/branch-scope/branch-scope';
import { AuditAction, Role, UserStatus } from '../../common/constants/enums';
import { TelegramNotifier } from '../../common/alert-bot/telegram-notifier';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { BranchDirectory } from '../branches/branch-directory.service';
import { chooseScope } from '../branches/domain/choose-scope';
import { AUTH_USER_RELATIONS, authUserOf } from '../permissions/auth-user';
import { loadTwoFactorState } from '../two-factor/two-factor-state';
import { User } from '../users/entities/user.entity';
import { dropStaffLink } from './drop-staff-link';
import { StaffTelegramCode, StaffTelegramLink } from './entities/staff-telegram.entities';

const CODE_TTL_MS = 10 * 60_000;
const hashOf = (code: string): string => createHash('sha256').update(code).digest('hex');

/** An employee as the bot sees them on this very message: a blocked account or a changed role counts at once. */
export interface LinkedEmployee {
  link: StaffTelegramLink;
  user: AuthUser;
  scope: BranchScope;
}

export type EmployeeLookup = LinkedEmployee | 'unknown' | 'open-app';

/** Which Telegram account belongs to which employee. Runs over all branches; callers narrow the scope with `scope`. */
@Injectable()
export class StaffLinkService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly branches: BranchDirectory,
    private readonly notifier: TelegramNotifier,
    private readonly audit: AuditService,
  ) {}

  linkOf(userId: string): Promise<StaffTelegramLink | null> {
    return this.dataSource.getRepository(StaffTelegramLink).findOne({ where: { userId } });
  }

  allNotified(): Promise<StaffTelegramLink[]> {
    return this.dataSource.getRepository(StaffTelegramLink).find({ where: { notify: true } });
  }

  /** A one-time code for the deep link; replaces an earlier one. */
  async issueCode(userId: string): Promise<{ code: string; expiresAt: Date }> {
    const code = randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + CODE_TTL_MS);
    await this.dataSource.getRepository(StaffTelegramCode).upsert({ userId, codeHash: hashOf(code), expiresAt }, ['userId']);
    return { code, expiresAt };
  }

  /** Connects the Telegram account that pressed the link. The code works once; the account leaves its previous owner. */
  async connect(code: string, from: { id: number; username?: string }, chatId: number): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const deleted = await manager.createQueryBuilder().delete().from(StaffTelegramCode).where('code_hash = :hash', { hash: hashOf(code) }).returning(['userId', 'expiresAt']).execute();
      const row = (deleted.raw as { user_id: string; expires_at: Date }[])[0];
      if (!row || new Date(row.expires_at).getTime() < Date.now()) return false;
      const repo = manager.getRepository(StaffTelegramLink);
      await repo.delete({ telegramUserId: from.id });
      await repo.delete({ userId: row.user_id });
      await repo.insert({ userId: row.user_id, telegramUserId: from.id, chatId, username: from.username ?? null });
      await this.audit.log(
        {
          userId: row.user_id,
          action: AuditAction.CREATE,
          module: AUDIT_MODULES.STAFF_BOT,
          entity: 'StaffTelegramLink',
          entityId: row.user_id,
          newValue: { telegramUserId: from.id, telegramUsername: from.username ?? null },
          description: `Staff bot connected to Telegram user ${from.id}${from.username ? ` (@${from.username})` : ''}`,
        },
        manager,
      );
      return true;
    });
  }

  async disconnect(userId: string, meta?: RequestMeta): Promise<void> {
    if (!(await this.linkOf(userId))) return;
    await this.dataSource.transaction(async (manager) => {
      await dropStaffLink(manager, userId);
      await this.audit.log({ userId, action: AuditAction.DELETE, module: AUDIT_MODULES.STAFF_BOT, entity: 'StaffTelegramLink', entityId: userId, description: 'Staff bot disconnected', meta }, manager);
    });
  }

  async update(userId: string, patch: Partial<Pick<StaffTelegramLink, 'language' | 'notify' | 'chatId'>>): Promise<void> {
    await this.dataSource.getRepository(StaffTelegramLink).update({ userId }, patch);
  }

  /** Marks the evening report of `day` as taken; false when it already was (or another process took it). */
  async claimReport(userId: string, day: string): Promise<boolean> {
    const res = await this.dataSource
      .createQueryBuilder()
      .update(StaffTelegramLink)
      .set({ lastReportOn: day })
      .where('user_id = :userId AND notify AND (last_report_on IS NULL OR last_report_on < :day)', { userId, day })
      .execute();
    return !!res.affected;
  }

  async byTelegram(telegramUserId: number): Promise<EmployeeLookup> {
    const link = await this.dataSource.getRepository(StaffTelegramLink).findOne({ where: { telegramUserId } });
    return link ? this.employee(link) : 'unknown';
  }

  async employee(link: StaffTelegramLink): Promise<EmployeeLookup> {
    const { manager } = this.dataSource;
    const user = await manager.getRepository(User).findOne({ where: { id: link.userId }, relations: AUTH_USER_RELATIONS });
    if (!user || user.status !== UserStatus.ACTIVE || user.role === Role.KIOSK) return 'unknown';
    const twoFactor = await loadTwoFactorState(manager, user, this.notifier.twoFactorEnabled);
    if (user.mustChangePassword || twoFactor.setupRequired) return 'open-app';
    const active = await this.branches.active();
    if (user.branchId && !active.some((b) => b.id === user.branchId)) return 'unknown';
    return { link, user: await authUserOf(manager, user, false), scope: chooseScope(user.branchId, undefined, active) };
  }
}
