import { DEFAULT_LANG, I18nKey, isLang, Lang } from './i18n.types';
import { en } from './locales/en';
import { ru } from './locales/ru';
import { tr } from './locales/tr';
import { uz } from './locales/uz';
import { uzCyrl } from './locales/uz-cyrl';

const DICTIONARIES: Record<Lang, Record<I18nKey, string>> = { uz, 'uz-cyrl': uzCyrl, ru, en, tr };

/** Translate `key`; `{name}` placeholders are replaced from `params`. Falls back to uz, then to the key itself. */
export const t = (lang: Lang, key: I18nKey, params?: Record<string, string | number>): string => {
  const raw = DICTIONARIES[lang]?.[key] ?? DICTIONARIES[DEFAULT_LANG][key] ?? key;
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m));
};

/** Bound translator for one request: `const tr = translator(lang); tr('receipt.total')`. */
export const translator =
  (lang: Lang) =>
  (key: I18nKey, params?: Record<string, string | number>): string =>
    t(lang, key, params);

/** Maps an Accept-Language entry ("uz-Cyrl-UZ", "ru-RU", "en-US", "tr") to a supported Lang, or null. */
const matchTag = (tag: string): Lang | null => {
  const parts = tag.toLowerCase().split('-');
  const base = parts[0];
  if (base === 'uz') return parts.includes('cyrl') ? 'uz-cyrl' : 'uz';
  if (base === 'ru') return 'ru';
  if (base === 'en') return 'en';
  if (base === 'tr') return 'tr';
  return null;
};

/** `?lang=` wins when valid; otherwise the best Accept-Language match; otherwise uz. Never throws. */
export const resolveLang = (query: unknown, acceptLanguage: string | undefined): Lang => {
  if (isLang(query)) return query;
  if (!acceptLanguage) return DEFAULT_LANG;
  const ranked = acceptLanguage
    .split(',')
    .map((part, index) => {
      const [tag, ...attrs] = part.trim().split(';');
      const q = attrs.map((a) => a.trim()).find((a) => a.startsWith('q='));
      return { tag: tag.trim(), q: q ? Number(q.slice(2)) || 0 : 1, index };
    })
    .filter((x) => x.tag && x.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);
  for (const { tag } of ranked) {
    const lang = matchTag(tag);
    if (lang) return lang;
  }
  return DEFAULT_LANG;
};
