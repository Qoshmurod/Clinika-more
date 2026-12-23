const UZ_PREFIX = '998'
const UZ_LOCAL_DIGITS = 9

const group = (local: string): string =>
  [local.slice(0, 2), local.slice(2, 5), local.slice(5, 7), local.slice(7, 9)].filter(Boolean).join(' ')

/**
 * The nine digits after +998, or null when the input is not one complete Uzbek number. The length decides, not the first
 * digits: "99 123 45 67" is a local number of an operator whose code only looks like the start of 998.
 */
function uzLocalDigits(input: string): string | null {
  const digits = input.replace(/\D/g, '')
  if (digits.length === UZ_LOCAL_DIGITS && !input.trim().startsWith('+')) return digits
  if (digits.length === UZ_PREFIX.length + UZ_LOCAL_DIGITS && digits.startsWith(UZ_PREFIX)) return digits.slice(UZ_PREFIX.length)
  return null
}

/** A complete Uzbek number becomes "+998 90 123 45 67". Anything else (unfinished, foreign) is returned as typed. */
export function formatUzPhone(input: string): string {
  const local = uzLocalDigits(input)
  return local ? `+${UZ_PREFIX} ${group(local)}` : input.trim()
}

/** For a field that shows "+998" next to the input: groups the digits typed after the code, "90 123 45 67". */
export function formatUzLocalPhone(input: string): string {
  return group((uzLocalDigits(input) ?? input.replace(/\D/g, '')).slice(0, UZ_LOCAL_DIGITS))
}

/** "+998 90 123 45 67" or "90 123 45 67" → "+998901234567" */
export function normalizePhone(input: string): string {
  const local = uzLocalDigits(input)
  const digits = local ? UZ_PREFIX + local : input.replace(/\D/g, '')
  return digits ? `+${digits}` : ''
}

export function isValidUzPhone(input: string): boolean {
  return /^\+998\d{9}$/.test(normalizePhone(input))
}

/** A complete Uzbek number, or a foreign one written with its "+" and country code. */
export function isCompletePhone(input: string): boolean {
  const foreign = input.trim().startsWith('+') && !input.replace(/\D/g, '').startsWith(UZ_PREFIX)
  return isValidUzPhone(input) || (foreign && PHONE_PATTERN.test(normalizePhone(input)))
}

export const PHONE_PATTERN = /^\+?\d{7,15}$/
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
