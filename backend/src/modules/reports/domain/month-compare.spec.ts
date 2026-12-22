import { changePercent, monthWindows, previousMonthOf } from './month-compare';

describe('month-compare', () => {
  it('compares a finished month with the whole previous month', () => {
    expect(monthWindows('2026-03', '2026-12-18')).toEqual({
      month: '2026-03',
      previousMonth: '2026-02',
      current: { dateFrom: '2026-03-01', dateTo: '2026-03-31' },
      previous: { dateFrom: '2026-02-01', dateTo: '2026-02-28' },
      partial: false,
    });
  });

  it('compares the month in progress day for day', () => {
    const w = monthWindows(undefined, '2026-12-18');
    expect(w).toMatchObject({
      month: '2026-12',
      previousMonth: '2026-11',
      current: { dateFrom: '2026-12-01', dateTo: '2026-12-18' },
      previous: { dateFrom: '2026-11-01', dateTo: '2026-11-18' },
      partial: true,
    });
  });

  it('caps the previous window at the last day of a shorter month', () => {
    expect(monthWindows('2027-03', '2027-03-30')).toMatchObject({ previous: { dateFrom: '2027-02-01', dateTo: '2027-02-28' }, partial: true });
    expect(monthWindows('2026-12', '2026-12-31')).toMatchObject({ partial: false, previous: { dateTo: '2026-11-30' } });
  });

  it('crosses the year and refuses a future month', () => {
    expect(previousMonthOf('2027-01')).toBe('2026-12');
    expect(monthWindows('2027-01', '2026-12-18')).toBe('FUTURE');
  });

  it('computes the change in percent', () => {
    expect(changePercent(150, 100)).toBe(50);
    expect(changePercent(50, 150)).toBe(-66.7);
    expect(changePercent(10, 0)).toBeNull();
    expect(changePercent(0, 0)).toBeNull();
  });
});
