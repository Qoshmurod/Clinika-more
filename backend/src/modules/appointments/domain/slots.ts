/** Minutes from local midnight. */
export interface MinuteRange {
  start: number;
  end: number;
}

export interface SlotInput {
  /** Reception hours of the day; null = the doctor does not receive. */
  hours: MinuteRange | null;
  breakTime: MinuteRange | null;
  /** Step between two slot starts. */
  slotMinutes: number;
  /** Length of the visit being booked (a multiple of the step, see `visitLength`). */
  lengthMinutes: number;
  busy: MinuteRange[];
  /** Earliest start allowed (today: the current minute). */
  notBefore?: number;
}

export const toMinutes = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

export const toTime = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** A visit takes whole slots: a 25-minute service with 15-minute slots takes 30 minutes. */
export const visitLength = (serviceMinutes: number | null | undefined, slotMinutes: number): number =>
  Math.max(1, Math.ceil((serviceMinutes ?? 0) / slotMinutes)) * slotMinutes;

const overlaps = (a: MinuteRange, b: MinuteRange): boolean => a.start < b.end && b.start < a.end;

/** Start minutes at which the whole visit fits into the reception hours, outside the break and other bookings. */
export const freeSlots = ({ hours, breakTime, slotMinutes, lengthMinutes, busy, notBefore = 0 }: SlotInput): number[] => {
  if (!hours) return [];
  const taken = breakTime ? [...busy, breakTime] : busy;
  const out: number[] = [];
  for (let start = hours.start; start + lengthMinutes <= hours.end; start += slotMinutes) {
    const visit = { start, end: start + lengthMinutes };
    if (start >= notBefore && !taken.some((t) => overlaps(visit, t))) out.push(start);
  }
  return out;
};
