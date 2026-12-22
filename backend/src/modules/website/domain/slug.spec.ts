import { slugify, uniqueSlug, SLUG_MAX_LENGTH } from './slug';

describe('slugify', () => {
  it('turns Uzbek latin titles into ASCII slugs', () => {
    expect(slugify('Yangi bo‘lim ochildi!')).toBe('yangi-bolim-ochildi');
    expect(slugify("  O'zbekiston   sog'liqni saqlash  ")).toBe('ozbekiston-sogliqni-saqlash');
  });

  it('transliterates Cyrillic and Turkish letters', () => {
    expect(slugify('Новое отделение кардиологии')).toBe('novoe-otdelenie-kardiologii');
    expect(slugify('Янги бўлим')).toBe('yangi-bolim');
    expect(slugify('Çocuk sağlığı günü')).toBe('cocuk-sagligi-gunu');
  });

  it('falls back when nothing usable is left and caps the length', () => {
    expect(slugify('!!!')).toBe('maqola');
    const long = slugify('a '.repeat(200));
    expect(long.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH);
    expect(long.endsWith('-')).toBe(false);
  });
});

describe('uniqueSlug', () => {
  it('appends the first free number', () => {
    expect(uniqueSlug('news', new Set())).toBe('news');
    expect(uniqueSlug('news', new Set(['news']))).toBe('news-2');
    expect(uniqueSlug('news', new Set(['news', 'news-2', 'news-3']))).toBe('news-4');
  });
});
