import { createHash, randomInt } from 'crypto';

export const RECOVERY = { COUNT: 10, LENGTH: 16, GROUP: 4 } as const;

/** No 0/O and 1/I/L, which look alike on paper. 31 symbols, so 16 of them carry about 79 bits. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

const newRecoveryCode = (): string => Array.from({ length: RECOVERY.LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export const newRecoveryCodes = (): string[] => {
  const codes = new Set<string>();
  while (codes.size < RECOVERY.COUNT) codes.add(newRecoveryCode());
  return [...codes];
};

/** "ABCDEFGH…" → "ABCD-EFGH-…" */
export const formatRecoveryCode = (code: string): string => (code.match(new RegExp(`.{${RECOVERY.GROUP}}`, 'g')) ?? [code]).join('-');

/** Typed in any case, with or without dashes and spaces; null when it cannot be a recovery code. */
export function parseRecoveryCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const code = input.replace(/[\s-]/g, '').toUpperCase();
  return code.length === RECOVERY.LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

/** The codes are random and long, so a fast hash is enough: there is nothing to guess from a list. */
export const recoveryCodeHash = (userId: string, code: string): string => createHash('sha256').update(`${userId}:${code}`).digest('hex');
