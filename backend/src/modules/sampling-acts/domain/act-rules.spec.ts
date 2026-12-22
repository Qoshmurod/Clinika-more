import { checkActTimes, formatActNumber } from './act-rules';

describe('sampling act rules', () => {
  const now = new Date('2026-12-22T09:00:00Z');
  const at = (time: string) => new Date(`2026-12-22T${time}:00Z`);

  it('numbers acts within a year', () => {
    expect(formatActNumber(2026, 7)).toBe('0007/2026');
    expect(formatActNumber(2026, 12345)).toBe('12345/2026');
  });

  it('accepts a sample delivered after it was taken', () => {
    expect(checkActTimes(at('07:00'), at('08:30'), now)).toBeNull();
    expect(checkActTimes(at('08:30'), at('08:30'), now)).toBeNull();
  });

  it('refuses a delivery before the sampling or in the future', () => {
    expect(checkActTimes(at('08:30'), at('07:00'), now)).toBe('delivered-before-sampled');
    expect(checkActTimes(at('08:30'), at('10:00'), now)).toBe('in-future');
    expect(checkActTimes(at('08:30'), at('09:03'), now)).toBeNull();
  });
});
