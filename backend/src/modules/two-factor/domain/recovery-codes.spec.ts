import { formatRecoveryCode, newRecoveryCodes, parseRecoveryCode, RECOVERY, recoveryCodeHash } from './recovery-codes';

describe('recovery codes', () => {
  it('makes ten different codes that survive printing and typing', () => {
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(RECOVERY.COUNT);
    for (const code of codes) {
      expect(formatRecoveryCode(code)).toMatch(/^([2-9A-Z]{4}-){3}[2-9A-Z]{4}$/);
      expect(parseRecoveryCode(` ${formatRecoveryCode(code).toLowerCase()} `)).toBe(code);
    }
  });

  it.each(['123456', '', 'ABCD-EFGH-JKMN', 'ABCD-EFGH-JKMN-PQR0', null])('does not take %p for one', (input) => {
    expect(parseRecoveryCode(input)).toBeNull();
  });

  it('hashes per account', () => {
    expect(recoveryCodeHash('u1', 'X')).not.toBe(recoveryCodeHash('u2', 'X'));
  });
});
