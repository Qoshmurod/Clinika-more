/** Connection between the staff app and the public website (Sozlamalar → Veb-sayt). */
export interface WebsiteSettings {
  /** Off: the public /website API answers 503, the site shows "temporarily unavailable"; news can still be prepared here. */
  enabled: boolean;
  /** Public address of the website, for the "Open site" button; empty when not set. */
  siteUrl: string;
  /** Title the public site shows; empty falls back to the clinic name. */
  siteName: string;
  /** The site's own links, never the staff Kontakt panel's. Empty: the site hides that icon. */
  telegram: string;
  instagram: string;
  facebook: string;
}

export const WEBSITE_SETTINGS_KEY = 'websiteSettings';
export const SITE_URL_PATTERN = /^https?:\/\/[^\s/$.?#][^\s]*$/i;

/**
 * `@name`, `name`, `t.me/name` and a full link all become one canonical https URL.
 * The result is always rebuilt on `host`, so a value typed into the wrong field can never
 * point the site at another domain; anything that is not a plain handle is dropped.
 */
const HANDLE_PATTERN = /^[A-Za-z0-9._+-]{1,60}(?:\/[A-Za-z0-9._+-]{1,60})?$/;

const socialUrl = (value: unknown, host: string): string => {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  const handle = raw
    .replace(/^https?:\/\//i, '')
    .replace(new RegExp(`^(?:www\\.)?${host.replace(/\./g, '\\.')}/`, 'i'), '')
    .replace(/^@/, '')
    .split(/[?#]/)[0]
    .replace(/^\/+|\/+$/g, '');
  return HANDLE_PATTERN.test(handle) ? `https://${host}/${handle}` : '';
};

/** Defaults to enabled, so installations that already run the website keep working after the update. */
export const normalizeWebsiteSettings = (value: unknown): WebsiteSettings => {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const url = typeof v.siteUrl === 'string' ? v.siteUrl.trim().replace(/\/+$/, '') : '';
  return {
    enabled: typeof v.enabled === 'boolean' ? v.enabled : true,
    siteUrl: SITE_URL_PATTERN.test(url) ? url.slice(0, 200) : '',
    siteName: typeof v.siteName === 'string' ? v.siteName.trim().slice(0, 120) : '',
    telegram: socialUrl(v.telegram, 't.me'),
    instagram: socialUrl(v.instagram, 'instagram.com'),
    facebook: socialUrl(v.facebook, 'facebook.com'),
  };
};
