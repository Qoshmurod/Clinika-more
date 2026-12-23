import { daysBetween, isExpected, isOutOfLimits, limitsText, nextValidFrom, scheduleOn, slotState, TemperatureSchedule } from './temperature';

const schedule = (over: Partial<TemperatureSchedule> = {}): TemperatureSchedule => ({
  validFrom: '2026-03-01',
  low: 2,
  high: 8,
  shifts: [{ name: 'A', until: '10:00' }],
  weekdays: [1, 2, 3, 4, 5],
  ...over,
});

describe('temperature log', () => {
  it('compares with either limit, both inclusive', () => {
    expect([1.9, 2, 8, 8.1].map((v) => isOutOfLimits(v, schedule()))).toEqual([true, false, false, true]);
    expect(isOutOfLimits(-30, schedule({ low: null, high: -18 }))).toBe(false);
  });

  it('uses the schedule in force on the day', () => {
    const list = [schedule(), schedule({ validFrom: '2026-03-10', high: 6 })];
    expect(scheduleOn(list, '2026-02-28')).toBeNull();
    expect(scheduleOn(list, '2026-03-09')?.high).toBe(8);
    expect(scheduleOn(list, '2026-03-10')?.high).toBe(6);
  });

  it('expects nothing on a day off, before the start or after the point is closed', () => {
    expect(isExpected(schedule(), '2026-03-06', null)).toBe(true); // Friday
    expect(isExpected(schedule(), '2026-03-08', null)).toBe(false); // Sunday
    expect(isExpected(schedule(), '2026-03-06', '2026-03-06')).toBe(false);
    expect(isExpected(null, '2026-03-06', null)).toBe(false);
  });

  it('a reading is missed only after its time', () => {
    const now = { day: '2026-03-06', time: '10:00' };
    expect(slotState(null, '2026-03-06', '10:00', now)).toBe('WAITING');
    expect(slotState(null, '2026-03-06', '09:59', now)).toBe('MISSED');
    expect(slotState(null, '2026-03-05', '23:00', now)).toBe('MISSED');
    expect(slotState(null, '2026-03-07', '08:00', now)).toBe('WAITING');
    expect(slotState({ value: 9, isOut: true }, '2026-03-05', '10:00', now)).toBe('OUT');
    expect(slotState({ value: null, isOut: false }, '2026-03-05', '10:00', now)).toBe('NOT_MEASURED');
  });

  it('a new schedule starts after the days that already have readings', () => {
    expect(nextValidFrom('2026-03-06', null)).toBe('2026-03-06');
    expect(nextValidFrom('2026-03-06', '2026-03-05')).toBe('2026-03-06');
    expect(nextValidFrom('2026-03-31', '2026-03-31')).toBe('2026-04-01');
  });

  it('lists days across a month end and prints limits', () => {
    expect(daysBetween('2026-02-27', '2026-03-01')).toEqual(['2026-02-27', '2026-02-28', '2026-03-01']);
    expect(limitsText(schedule())).toBe('2 … 8 °C');
    expect(limitsText(schedule({ low: null, high: -18 }))).toBe('≤ -18 °C');
  });
});
