export const LOCALE_CODES = ['uz', 'uz-cyrl', 'ru', 'en', 'tr'] as const
export type LocaleCode = (typeof LOCALE_CODES)[number]
export const isLocaleCode = (v: unknown): v is LocaleCode => typeof v === 'string' && (LOCALE_CODES as readonly string[]).includes(v)
/** Short labels for touch buttons (kiosk / TV). */
export const LOCALE_SHORT: Record<LocaleCode, string> = { uz: "O'zb", 'uz-cyrl': 'Ўзб', ru: 'Рус', en: 'EN', tr: 'TR' }
