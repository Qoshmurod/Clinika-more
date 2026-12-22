import { LANGS } from './i18n.types';
import { resolveLang, t } from './i18n.util';

describe('i18n', () => {
  it('translates a key in every language', () => {
    expect(t('uz', 'report.col.patient')).toBe('Bemor');
    expect(t('uz-cyrl', 'report.col.patient')).toBe('Бемор');
    expect(t('ru', 'report.col.patient')).toBe('Пациент');
    expect(t('en', 'report.col.patient')).toBe('Patient');
    expect(t('tr', 'report.col.patient')).toBe('Hasta');
  });
  it('ignores params on keys without placeholders and never throws', () => {
    expect(t('uz', 'report.col.patient', { x: 1 })).toBe('Bemor');
    expect(t('tr', 'report.col.patient', {})).toBe('Hasta');
  });
  it('no dictionary has an empty value', () => {
    for (const lang of LANGS) expect(t(lang, 'report.title.payments')).not.toBe('');
  });
  describe('resolveLang', () => {
    it('prefers an explicit valid query value', () => {
      expect(resolveLang('tr', 'ru')).toBe('tr');
      expect(resolveLang('uz-cyrl', undefined)).toBe('uz-cyrl');
      expect(resolveLang('en', 'ru')).toBe('en');
    });
    it('falls back to uz on an unknown query value (never throws)', () => {
      expect(resolveLang('de', undefined)).toBe('uz');
      expect(resolveLang(['uz'], undefined)).toBe('uz');
      expect(resolveLang(42, undefined)).toBe('uz');
    });
    it('parses Accept-Language with quality values and region subtags', () => {
      expect(resolveLang(undefined, 'uz-Cyrl-UZ,ru;q=0.8')).toBe('uz-cyrl');
      expect(resolveLang(undefined, 'ru-RU,ru;q=0.9,en;q=0.8')).toBe('ru');
      expect(resolveLang(undefined, 'tr-TR')).toBe('tr');
      expect(resolveLang(undefined, 'uz-Latn-UZ')).toBe('uz');
      expect(resolveLang(undefined, 'en-US,en;q=0.9')).toBe('en');
      expect(resolveLang(undefined, 'uz-cyrl')).toBe('uz-cyrl');
      expect(resolveLang(undefined, 'de-DE,fr;q=0.9')).toBe('uz');
      expect(resolveLang(undefined, undefined)).toBe('uz');
    });
  });
});
