import { SecretBox } from './secret-box';

const secret = Buffer.from('12345678901234567890');

describe('SecretBox', () => {
  it('opens what it sealed, for the same owner only', () => {
    const box = new SecretBox(['a'.repeat(32)]);
    const sealed = box.seal(secret, 'u1');
    expect(sealed).not.toContain(secret.toString('base64'));
    expect(sealed.length).toBeLessThanOrEqual(255);
    expect(box.open(sealed, 'u1')).toEqual(secret);
    expect(box.open(sealed, 'u2')).toBeNull();
    expect(box.seal(secret, 'u1')).not.toBe(sealed);
  });

  it('still opens older secrets after a separate key is set', () => {
    const sealed = new SecretBox(['', 'jwt-secret']).seal(secret, 'u1');
    expect(new SecretBox(['own-key', 'jwt-secret']).open(sealed, 'u1')).toEqual(secret);
    expect(new SecretBox(['own-key']).open(sealed, 'u1')).toBeNull();
  });

  it('refuses a changed text', () => {
    const box = new SecretBox(['key']);
    const parts = box.seal(secret, 'u1').split('.');
    const data = Buffer.from(parts[4], 'base64');
    data[0] ^= 1;
    expect(box.open([...parts.slice(0, 4), data.toString('base64')].join('.'), 'u1')).toBeNull();
    expect(box.open('garbage', 'u1')).toBeNull();
  });

  it('does not work without a key', () => {
    expect(() => new SecretBox(['', ''])).toThrow();
  });
});
