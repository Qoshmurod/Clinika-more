import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'crypto';

/**
 * Encryption of authenticator secrets at rest (AES-256-GCM). The owner's id is authenticated with the text, so a secret
 * copied to another account's row does not open.
 *
 * The key comes from TWO_FACTOR_ENCRYPTION_KEY, or from JWT_REFRESH_SECRET when that is empty. Each text names its key,
 * and both keys are tried, so setting the variable later keeps the secrets saved before it readable.
 */
export class SecretBox {
  private readonly keys: { id: string; key: Buffer }[];

  /** `sources`: the first non-empty one encrypts, the others only decrypt. */
  constructor(sources: string[]) {
    this.keys = sources.filter(Boolean).map((source) => {
      const key = Buffer.from(hkdfSync('sha256', source, '', 'clinic two-factor secret v1', 32));
      return { key, id: createHash('sha256').update(key).digest('hex').slice(0, 8) };
    });
    if (!this.keys.length) throw new Error('No key for two-factor secrets');
  }

  seal(plain: Buffer, owner: string): string {
    const { id, key } = this.keys[0];
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(owner));
    const data = Buffer.concat([cipher.update(plain), cipher.final()]);
    return ['v1', id, iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join('.');
  }

  /** Null when the key is gone (the server secrets were replaced) or the text was changed. */
  open(sealed: string, owner: string): Buffer | null {
    const [version, id, iv, tag, data] = sealed.split('.');
    const key = this.keys.find((k) => k.id === id)?.key;
    if (version !== 'v1' || !key || !iv || !tag || !data) return null;
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'), { authTagLength: 16 });
      decipher.setAAD(Buffer.from(owner));
      decipher.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]);
    } catch {
      return null;
    }
  }
}
