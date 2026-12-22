import { WEBSITE_LOCALES, WebsiteLocale } from './website-locales';

/** Texts of the website home page, edited in the staff app (Veb-sayt → Sayt matnlari). */
export interface SiteTexts {
  heroTitle: string;
  heroText: string;
  about: string;
}

export type SiteContent = Record<WebsiteLocale, SiteTexts>;

export const SITE_CONTENT_SETTING_KEY = 'websiteContent';

const EMPTY: SiteTexts = { heroTitle: '', heroText: '', about: '' };

/** Missing languages / fields become empty strings; unknown keys are dropped. */
export const normalizeSiteContent = (value: unknown): SiteContent => {
  const source = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const result = {} as SiteContent;
  for (const locale of WEBSITE_LOCALES) {
    const entry = (source[locale] && typeof source[locale] === 'object' ? source[locale] : {}) as Record<string, unknown>;
    result[locale] = {
      heroTitle: typeof entry.heroTitle === 'string' ? entry.heroTitle : EMPTY.heroTitle,
      heroText: typeof entry.heroText === 'string' ? entry.heroText : EMPTY.heroText,
      about: typeof entry.about === 'string' ? entry.about : EMPTY.about,
    };
  }
  return result;
};
