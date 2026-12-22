export const OBJECT_KINDS = ['WATER', 'FOOD', 'AIR', 'SWAB', 'STERILITY', 'OTHER'] as const;
export type ObjectKind = (typeof OBJECT_KINDS)[number];

/** Printed on documents and stored as the sample type, next to patient samples' "Qon", "Siydik"... */
export const KIND_LABEL: Record<ObjectKind, string> = {
  WATER: 'Suv',
  FOOD: 'Oziq-ovqat',
  AIR: 'Havo',
  SWAB: 'Yuvindi (smiv)',
  STERILITY: 'Sterillik',
  OTHER: 'Boshqa',
};

/** "0007/2026": the numbering starts again each year. */
export const formatActNumber = (year: number, seq: number): string => `${String(seq).padStart(4, '0')}/${year}`;

/** Clocks of the desk and the server may differ a little. */
const CLOCK_SKEW_MS = 5 * 60_000;

export type ActTimesError = 'delivered-before-sampled' | 'in-future';

export const checkActTimes = (sampledAt: Date, deliveredAt: Date, now: Date): ActTimesError | null => {
  if (deliveredAt < sampledAt) return 'delivered-before-sampled';
  if (deliveredAt.getTime() > now.getTime() + CLOCK_SKEW_MS) return 'in-future';
  return null;
};
