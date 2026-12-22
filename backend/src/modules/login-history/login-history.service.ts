import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike, resolveSort } from '../../common/dto/pagination-query.dto';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { dayRangeToUtc } from '../../common/utils/time.util';
import { parseUserAgent } from '../../common/utils/user-agent.util';
import { SettingsService } from '../settings/settings.service';
import { LoginHistoryQueryDto } from './dto/login-history-query.dto';
import { LoginHistory } from './entities/login-history.entity';

const SORTS = { createdAt: 'h.loginAt', loginAt: 'h.loginAt', logoutAt: 'h.logoutAt' };

@Injectable()
export class LoginHistoryService {
  constructor(
    @InjectRepository(LoginHistory) private readonly repo: Repository<LoginHistory>,
    private readonly settings: SettingsService,
  ) {}

  async record(params: {
    userId: string | null;
    loginAttempt: string;
    success: boolean;
    failureReason?: string | null;
    /** The attempted account is a super admin → row visible to super admins only. */
    isSuperAdmin: boolean;
    meta: RequestMeta;
  }): Promise<LoginHistory> {
    const ua = parseUserAgent(params.meta.userAgent);
    return this.repo.save(
      this.repo.create({
        userId: params.userId,
        loginAttempt: params.loginAttempt.slice(0, 100),
        success: params.success,
        failureReason: params.failureReason ?? null,
        ip: params.meta.ip,
        userAgent: params.meta.userAgent,
        browser: ua.browser,
        os: ua.os,
        device: ua.device,
        isSuperAdmin: params.isSuperAdmin,
      }),
    );
  }

  /**
   * Times of the newest counted failures of one login (newest first): only those after the later of `since` and the
   * login's last successful sign-in, optionally from one IP. Feeds the lockout rule.
   */
  async recentFailures(params: { login: string; reasons: readonly string[]; since: Date; ip?: string | null; limit: number }): Promise<Date[]> {
    const qb = this.repo
      .createQueryBuilder('h')
      .select('h.loginAt', 'at')
      .where('h.loginAttempt = :login', { login: params.login })
      .andWhere('h.success = false')
      .andWhere('h.failureReason IN (:...reasons)', { reasons: params.reasons })
      .andWhere('h.loginAt > :since', { since: params.since })
      .andWhere(
        `h.loginAt > COALESCE((SELECT max(s.login_at) FROM login_history s WHERE s.login_attempt = :login AND s.success = true), '-infinity')`,
      )
      .orderBy('h.loginAt', 'DESC')
      .limit(params.limit);
    if (params.ip !== undefined) qb.andWhere('h.ip IS NOT DISTINCT FROM :ip', { ip: params.ip });
    const rows = await qb.getRawMany<{ at: Date | string }>();
    return rows.map((r) => new Date(r.at));
  }

  async markLogout(id: string | null): Promise<void> {
    if (!id) return;
    await this.repo.update({ id, logoutAt: IsNull() }, { logoutAt: new Date() });
  }

  /**
   * Super admin rows are hidden from everyone but that super admin — other super admins included; a user's own history
   * (`forceUserId` = viewer) is never filtered.
   */
  async findAll(query: LoginHistoryQueryDto, viewer: AuthUser, forceUserId?: string): Promise<Paginated<LoginHistory>> {
    const tz = await this.settings.getTimezone();
    const qb = this.repo
      .createQueryBuilder('h')
      .leftJoin('h.user', 'u')
      .addSelect(['u.id', 'u.login', 'u.firstName', 'u.lastName', 'u.role']);
    const userId = forceUserId ?? query.userId;
    if (userId) qb.andWhere('h.userId = :userId', { userId });
    if (forceUserId !== viewer.id) qb.andWhere('(h.isSuperAdmin = false OR h.userId = :viewerId)', { viewerId: viewer.id });
    if (query.success !== undefined) qb.andWhere('h.success = :success', { success: query.success });
    const range = dayRangeToUtc(tz, query.dateFrom, query.dateTo);
    if (range.from) qb.andWhere('h.loginAt >= :from', { from: range.from });
    if (range.to) qb.andWhere('h.loginAt < :to', { to: range.to });
    if (query.search) {
      qb.andWhere("(h.loginAttempt ILIKE :s ESCAPE '\\' OR h.ip ILIKE :s ESCAPE '\\' OR h.browser ILIKE :s ESCAPE '\\')", {
        s: `%${escapeLike(query.search)}%`,
      });
    }
    qb.orderBy(resolveSort(query.sortBy, SORTS), query.sortOrder).skip(query.skip).take(query.limit);
    const [items, total] = await qb.getManyAndCount();
    return paginated(items, total, query.page, query.limit);
  }
}
