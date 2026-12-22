import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { SettingValue, SystemSetting } from '../settings/entities/system-setting.entity';
import { SettingsService } from '../settings/settings.service';
import { WorkingHours } from '../settings/settings.types';
import { normalizeSiteContent, SITE_CONTENT_SETTING_KEY, SiteContent, SiteTexts } from './domain/site-content';
import { normalizeWebsiteSettings, WEBSITE_SETTINGS_KEY, WebsiteSettings } from './domain/site-settings';
import { WebsiteLocale } from './domain/website-locales';
import { UpdateSiteContentDto, UpdateWebsiteSettingsDto } from './dto/article.dto';

/** Everything the public website needs about the clinic, in one response. */
export interface WebsiteInfo {
  hospitalName: string;
  hasLogo: boolean;
  phone: string;
  address: string;
  workingHours: WorkingHours;
  telegram: string;
  instagram: string;
  facebook: string;
  texts: SiteTexts;
}

const DATA_URL = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/;

/**
 * Home page texts live in `system_settings` under their own key (not one of the staff settings),
 * so they are edited with WEBSITE_MANAGE rather than by the super admin only.
 */
/** Settings plus when the website last asked this API for data (shown as the connection status). */
export interface WebsiteSettingsView extends WebsiteSettings {
  lastRequestAt: string | null;
}

@Injectable()
export class SiteContentService {
  /** In memory: resets on restart, which is fine for a "is the site talking to us" indicator. */
  private lastRequestAt: Date | null = null;

  constructor(
    @InjectRepository(SystemSetting) private readonly repo: Repository<SystemSetting>,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  async get(): Promise<SiteContent> {
    const row = await this.repo.findOne({ where: { key: SITE_CONTENT_SETTING_KEY } });
    return normalizeSiteContent(row?.value);
  }

  async update(dto: UpdateSiteContentDto, actorId: string, meta: RequestMeta): Promise<SiteContent> {
    const before = await this.get();
    const after = normalizeSiteContent(dto);
    await this.repo.save({ key: SITE_CONTENT_SETTING_KEY, value: after as unknown as SettingValue, updatedById: actorId });
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      await this.audit.log({
        userId: actorId,
        action: AuditAction.UPDATE,
        module: AUDIT_MODULES.WEBSITE,
        entity: 'SiteContent',
        entityId: null,
        oldValue: before as unknown as Record<string, unknown>,
        newValue: after as unknown as Record<string, unknown>,
        description: 'Website texts updated',
        meta,
      });
    }
    return after;
  }

  // ───────────── connection settings (Sozlamalar → Veb-sayt) ─────────────

  async getSettings(): Promise<WebsiteSettings> {
    const row = await this.repo.findOne({ where: { key: WEBSITE_SETTINGS_KEY } });
    return normalizeWebsiteSettings(row?.value);
  }

  async settingsView(): Promise<WebsiteSettingsView> {
    return { ...(await this.getSettings()), lastRequestAt: this.lastRequestAt?.toISOString() ?? null };
  }

  async updateSettings(dto: UpdateWebsiteSettingsDto, actorId: string, meta: RequestMeta): Promise<WebsiteSettingsView> {
    const before = await this.getSettings();
    const after = normalizeWebsiteSettings(dto);
    await this.repo.save({ key: WEBSITE_SETTINGS_KEY, value: after as unknown as SettingValue, updatedById: actorId });
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      await this.audit.log({
        userId: actorId,
        action: AuditAction.UPDATE,
        module: AUDIT_MODULES.WEBSITE,
        entity: 'WebsiteSettings',
        entityId: null,
        oldValue: before as unknown as Record<string, unknown>,
        newValue: after as unknown as Record<string, unknown>,
        description: after.enabled === before.enabled ? 'Website settings updated' : after.enabled ? 'Website turned on' : 'Website turned off',
        meta,
      });
    }
    return this.settingsView();
  }

  /** Called by every public website endpoint: notes the request and refuses when the site is turned off. */
  async assertPublicEnabled(): Promise<void> {
    this.lastRequestAt = new Date();
    if (!(await this.getSettings()).enabled) throw new ServiceUnavailableException('Website is turned off in the clinic settings');
  }

  async info(locale: WebsiteLocale): Promise<WebsiteInfo> {
    const [s, content, web] = await Promise.all([this.settings.getAll(), this.get(), this.getSettings()]);
    return {
      // The name the public site shows: its own setting, or the clinic's name when that is empty.
      hospitalName: web.siteName || s.hospitalName,
      hasLogo: !!s.logo,
      phone: s.phone,
      address: s.address,
      workingHours: s.workingHours,
      // The site's own links. Never the staff Kontakt panel's, which are the software author's.
      telegram: web.telegram,
      instagram: web.instagram,
      facebook: web.facebook,
      texts: content[locale],
    };
  }

  async logo(): Promise<{ mime: string; data: Buffer } | null> {
    const { logo } = await this.settings.getAll();
    const match = logo ? DATA_URL.exec(logo) : null;
    return match ? { mime: match[1], data: Buffer.from(match[2], 'base64') } : null;
  }
}
