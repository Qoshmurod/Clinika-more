import { normalizeWebsiteSettings } from './site-settings';

describe('normalizeWebsiteSettings', () => {
  it('is enabled with no address by default', () => {
    expect(normalizeWebsiteSettings(undefined)).toEqual({ enabled: true, siteUrl: '', siteName: '', telegram: '', instagram: '', facebook: '' });
    expect(normalizeWebsiteSettings('junk')).toEqual({ enabled: true, siteUrl: '', siteName: '', telegram: '', instagram: '', facebook: '' });
  });

  it('keeps a valid address without the trailing slash', () => {
    expect(normalizeWebsiteSettings({ enabled: false, siteUrl: ' https://klinika.uz/ ' })).toEqual({ enabled: false, siteUrl: 'https://klinika.uz', siteName: '', telegram: '', instagram: '', facebook: '' });
  });

  it('drops anything that is not an http(s) address', () => {
    expect(normalizeWebsiteSettings({ siteUrl: 'javascript:alert(1)' }).siteUrl).toBe('');
    expect(normalizeWebsiteSettings({ siteUrl: 'klinika.uz' }).siteUrl).toBe('');
  });

  it('turns social handles into links on their own host only', () => {
    const s = normalizeWebsiteSettings({ telegram: '@klinika', instagram: 'javascript:alert(1)', facebook: 'facebook.com/klinika' });
    expect(s.telegram).toBe('https://t.me/klinika');
    expect(s.instagram).toBe('');
    expect(s.facebook).toBe('https://facebook.com/klinika');
  });
});
