import { uz } from './locales/uz';

export const LANGS = ['uz', 'uz-cyrl', 'ru', 'en', 'tr'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'uz';
export const isLang = (v: unknown): v is Lang => typeof v === 'string' && (LANGS as readonly string[]).includes(v);

/** Every translatable key — derived from the `uz` dictionary. */
export type I18nKey = keyof typeof uz;
