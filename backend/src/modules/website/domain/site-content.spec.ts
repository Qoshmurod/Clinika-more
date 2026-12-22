import { normalizeSiteContent } from './site-content';

describe('normalizeSiteContent', () => {
  it('fills every language and field, dropping junk', () => {
    const result = normalizeSiteContent({ uz: { heroTitle: 'Salom', about: 42, extra: 'x' }, de: { heroTitle: 'Hallo' } });
    expect(result.uz).toEqual({ heroTitle: 'Salom', heroText: '', about: '' });
    expect(result.ru).toEqual({ heroTitle: '', heroText: '', about: '' });
    expect(Object.keys(result)).toEqual(['uz', 'ru', 'en', 'tr']);
  });

  it('accepts null / non-objects', () => {
    expect(normalizeSiteContent(null).en.heroTitle).toBe('');
    expect(normalizeSiteContent('x').tr.about).toBe('');
  });
});
