import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

/** Time-based one-time codes of authenticator apps (RFC 6238: HMAC-SHA1, 6 digits, 30 seconds). Pure, unit tested. */
export const TOTP = {
  DIGITS: 6,
  STEP_SECONDS: 30,
  /** Steps accepted before and after the current one: covers typing time and a clock that is slightly off. */
  WINDOW: 1,
  /** RFC 4226 recommends 160 bits. */
  SECRET_BYTES: 20,
  /** How far the enrolment looks for a match only to tell the person that a clock is wrong (60 minutes). */
  DRIFT_STEPS: 120,
} as const;

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function toBase32(data: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  return bits > 0 ? out + BASE32[(value << (5 - bits)) & 31] : out;
}

export const newSecret = (): Buffer => randomBytes(TOTP.SECRET_BYTES);

export const stepAt = (now: number): number => Math.floor(now / 1000 / TOTP.STEP_SECONDS);

export function codeAt(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** TOTP.DIGITS).padStart(TOTP.DIGITS, '0');
}

const sameCode = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The time step the code belongs to, or null when it is wrong or too old. */
export function matchStep(secret: Buffer, code: string, now: number = Date.now()): number | null {
  const current = stepAt(now);
  let found: number | null = null;
  // No early return: the time taken does not tell which step matched.
  for (let step = current - TOTP.WINDOW; step <= current + TOTP.WINDOW; step++) {
    if (step >= 0 && sameCode(codeAt(secret, step), code)) found = step;
  }
  return found;
}

/**
 * Minutes between the phone's clock and the server's, when the code is right for another time (positive: the phone is
 * ahead); null when it does not match at all. Never used to accept a code.
 */
export function clockDrift(secret: Buffer, code: string, now: number = Date.now()): number | null {
  const current = stepAt(now);
  for (let d = TOTP.WINDOW + 1; d <= TOTP.DRIFT_STEPS; d++) {
    for (const offset of [d, -d]) {
      if (current + offset >= 0 && sameCode(codeAt(secret, current + offset), code)) {
        return Math.sign(offset) * Math.max(1, Math.round((d * TOTP.STEP_SECONDS) / 60));
      }
    }
  }
  return null;
}

/** The text of the QR code. */
export function otpauthUri(secret: Buffer, issuer: string, account: string): string {
  // A colon separates the issuer from the account in the label
  const name = issuer.replace(/:/g, ' ').trim() || 'Clinic';
  const label = `${encodeURIComponent(name)}:${encodeURIComponent(account)}`;
  return `otpauth://totp/${label}?secret=${toBase32(secret)}&issuer=${encodeURIComponent(name)}&algorithm=SHA1&digits=${TOTP.DIGITS}&period=${TOTP.STEP_SECONDS}`;
}
