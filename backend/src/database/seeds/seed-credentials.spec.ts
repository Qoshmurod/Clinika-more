import { resolveSeedPassword } from './seed-credentials';

describe('resolveSeedPassword', () => {
  it('falls back to the login in development', () => {
    expect(resolveSeedPassword('admin01', undefined, false, 'SEED_ADMIN_PASSWORD')).toBe('admin01');
    expect(resolveSeedPassword('admin01', '', false, 'SEED_ADMIN_PASSWORD')).toBe('admin01');
    expect(resolveSeedPassword('admin01', 'dev-pass', false, 'SEED_ADMIN_PASSWORD')).toBe('dev-pass');
  });

  it('refuses a missing password in production', () => {
    expect(() => resolveSeedPassword('admin01', undefined, true, 'SEED_ADMIN_PASSWORD')).toThrow(/SEED_ADMIN_PASSWORD is not set/);
    expect(() => resolveSeedPassword('admin01', '', true, 'SEED_ADMIN_PASSWORD')).toThrow(/is not set/);
  });

  it('refuses known defaults and the login itself in production', () => {
    for (const pw of ['admin01', 'ADMIN01', 'panel01', 'change_me_admin_password', 'myLogin']) {
      expect(() => resolveSeedPassword('mylogin', pw, true, 'SEED_ADMIN_PASSWORD')).toThrow(/known default/);
    }
  });

  it('refuses short passwords in production', () => {
    expect(() => resolveSeedPassword('admin01', 'Sh0rt!pw', true, 'SEED_ADMIN_PASSWORD')).toThrow(/shorter than 12/);
  });

  it('accepts a strong password in production', () => {
    expect(resolveSeedPassword('admin01', 'k3Jd9xQp2LmZ7vRt', true, 'SEED_ADMIN_PASSWORD')).toBe('k3Jd9xQp2LmZ7vRt');
  });
});
