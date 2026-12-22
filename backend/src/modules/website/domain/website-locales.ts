/** Languages of the public website (same set as the staff interface). */
export const WEBSITE_LOCALES = ['uz', 'ru', 'en', 'tr'] as const;
export type WebsiteLocale = (typeof WEBSITE_LOCALES)[number];
