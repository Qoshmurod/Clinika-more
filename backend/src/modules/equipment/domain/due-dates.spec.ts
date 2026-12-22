import { addMonths, alertNeeded, daysBetween, dueLevel, nextDue } from './due-dates';

describe('equipment due dates', () => {
  it('adds months safely', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-03-15', 12)).toBe('2027-03-15');
    expect(addMonths('2026-12-10', 6)).toBe('2027-06-10');
  });

  it('computes levels', () => {
    expect(daysBetween('2026-12-01', '2026-12-31')).toBe(30);
    expect(dueLevel(null, '2026-12-19', 30)).toBe(0);
    expect(dueLevel('2027-03-01', '2026-12-19', 30)).toBe(0);
    expect(dueLevel('2027-01-18', '2026-12-19', 30)).toBe(1);
    expect(dueLevel('2026-12-19', '2026-12-19', 30)).toBe(1);
    expect(dueLevel('2026-12-18', '2026-12-19', 30)).toBe(2);
  });

  it('computes the next date and alerts once per rise', () => {
    expect(nextDue('2026-05-10', 12)).toBe('2027-05-10');
    expect(nextDue('2026-05-10', 12, '2027-04-30')).toBe('2027-04-30');
    expect(nextDue('2026-05-10', null)).toBeNull();
    expect(alertNeeded(1, 0)).toBe(true);
    expect(alertNeeded(2, 1)).toBe(true);
    expect(alertNeeded(1, 1)).toBe(false);
    expect(alertNeeded(0, 2)).toBe(false);
  });
});
