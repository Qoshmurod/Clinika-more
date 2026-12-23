import { clockDrift, codeAt, matchStep, otpauthUri, stepAt, toBase32 } from './totp';

const SECRET = Buffer.from('12345678901234567890');

describe('totp', () => {
  // RFC 6238, appendix B (SHA-1), last 6 of the 8 digits
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('matches the RFC code at %s s', (seconds, code) => {
    expect(codeAt(SECRET, stepAt(seconds * 1000))).toBe(code);
  });

  // RFC 4648, section 10 (without padding)
  it.each([['f', 'MY'], ['fo', 'MZXQ'], ['foo', 'MZXW6'], ['foob', 'MZXW6YQ'], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI']])('base32 of %s', (text, encoded) => {
    expect(toBase32(Buffer.from(text))).toBe(encoded);
  });

  it('accepts one step to either side and nothing further', () => {
    const now = 1_800_000_000_000;
    const step = stepAt(now);
    for (const d of [-1, 0, 1]) expect(matchStep(SECRET, codeAt(SECRET, step + d), now)).toBe(step + d);
    for (const d of [-2, 2, 40]) expect(matchStep(SECRET, codeAt(SECRET, step + d), now)).toBeNull();
  });

  it('tells how far the clocks are apart, and in which direction', () => {
    const now = 1_800_000_000_000;
    const step = stepAt(now);
    expect(clockDrift(SECRET, codeAt(SECRET, step + 20), now)).toBe(10);
    expect(clockDrift(SECRET, codeAt(SECRET, step - 6), now)).toBe(-3);
    expect(clockDrift(SECRET, codeAt(SECRET, step + 5000), now)).toBeNull();
  });

  it('escapes the clinic name in the QR text', () => {
    const uri = new URL(otpauthUri(SECRET, 'Sanepid: laboratoriya & kassa', 'admin01'));
    expect(uri.protocol).toBe('otpauth:');
    expect(uri.searchParams.get('secret')).toBe(toBase32(SECRET));
    expect(uri.searchParams.get('issuer')).toBe('Sanepid  laboratoriya & kassa');
    expect(uri.pathname.split(':')).toHaveLength(2);
  });
});
