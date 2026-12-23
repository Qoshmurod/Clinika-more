import { addMonths, outcome } from './training-rules';

const row = (over: Partial<Parameters<typeof outcome>[0]> = {}) => ({ attended: true, correct: null, total: null, passed: null, ...over });

describe('training rules', () => {
  it('with a pass mark the score decides, exactly at the mark is a pass', () => {
    expect(outcome(row({ correct: 14, total: 20 }), 70)).toBe(true);
    expect(outcome(row({ correct: 13, total: 20, passed: true }), 70)).toBe(false);
    expect(outcome(row({ correct: 2, total: 3 }), 67)).toBe(false);
    expect(outcome(row({ passed: true }), 70)).toBeNull();
  });

  it('without a pass mark the trainer decides', () => {
    expect(outcome(row(), null)).toBeNull();
    expect(outcome(row({ passed: true }), null)).toBe(true);
    expect(outcome(row({ correct: 20, total: 20, passed: false }), null)).toBe(false);
  });

  it('an absent person never passes', () => {
    expect(outcome(row({ attended: false, passed: true }), null)).toBe(false);
    expect(outcome(row({ attended: false, correct: 20, total: 20 }), 70)).toBe(false);
  });

  it('adds months without running into the next month', () => {
    expect(addMonths('2026-12-22', 12)).toBe('2027-12-22');
    expect(addMonths('2026-08-31', 6)).toBe('2027-02-28');
    expect(addMonths('2027-08-31', 6)).toBe('2028-02-29');
    expect(addMonths('2028-02-29', 12)).toBe('2029-02-28');
  });
});
