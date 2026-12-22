/** Uzbekistan country code: a bare 9-digit number ("90 123 45 67") is a local one. */
const UZ_COUNTRY_CODE = '998';
const LOCAL_DIGITS = 9;

/**
 * Comparable form of a phone number: digits only, with the country code ("+998 90 123-45-67", "998901234567" and
 * "90 123 45 67" all → "998901234567"). Use it where the number proves who someone is (the Telegram bot), so that
 * two numbers from different countries sharing their last 9 digits stay different.
 */
export const canonicalPhone = (raw: string | null | undefined): string => {
  const digits = (raw ?? '').replace(/\D/g, '');
  return digits.length === LOCAL_DIGITS ? UZ_COUNTRY_CODE + digits : digits;
};

/** Last 9 digits — an indexable pre-filter only; confirm a match with `canonicalPhone`. */
export const phoneTail = (raw: string | null | undefined): string => (raw ?? '').replace(/\D/g, '').slice(-LOCAL_DIGITS);

export const samePhone = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const ca = canonicalPhone(a);
  return ca.length >= LOCAL_DIGITS && ca === canonicalPhone(b);
};
