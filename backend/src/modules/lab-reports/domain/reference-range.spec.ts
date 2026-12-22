import { Gender } from '../../../common/constants/enums';
import { ageInMonths, flagNumber, flagText, formatReference, parseNumber, pickRange, RangeRule } from './reference-range';

const r = (p: Partial<RangeRule>): RangeRule => ({ gender: null, ageFromMonths: null, ageToMonths: null, low: null, high: null, criticalLow: null, criticalHigh: null, normalText: null, ...p });

describe('reference ranges', () => {
  it('computes age in whole months', () => {
    expect(ageInMonths('2000-06-15', new Date('2026-06-14T10:00:00Z'))).toBe(311);
    expect(ageInMonths('2000-06-15', new Date('2026-06-15T10:00:00Z'))).toBe(312);
    expect(ageInMonths(null, new Date())).toBeNull();
    expect(ageInMonths('2030-01-01', new Date('2026-01-01'))).toBe(0);
  });

  it('prefers the sex-specific and the narrower age band', () => {
    const general = r({ low: 120, high: 160 });
    const men = r({ gender: Gender.MALE, low: 130, high: 170 });
    const women = r({ gender: Gender.FEMALE, low: 120, high: 150 });
    const child = r({ ageFromMonths: 12, ageToMonths: 144, low: 110, high: 140 });
    const ranges = [general, men, women, child];
    expect(pickRange(ranges, Gender.MALE, 400)).toBe(men);
    expect(pickRange(ranges, Gender.FEMALE, 400)).toBe(women);
    expect(pickRange(ranges, null, 400)).toBe(general);
    expect(pickRange(ranges, null, 60)).toBe(child);
    expect(pickRange(ranges, null, null)).toBe(general);
    expect(pickRange([child], null, null)).toBeNull();
    expect(pickRange([child], null, 144)).toBeNull();
  });

  it('flags numbers', () => {
    const range = r({ low: 3.5, high: 5, criticalLow: 2.5, criticalHigh: 6.5 });
    expect(flagNumber(4, range)).toBe('N');
    expect(flagNumber(3.5, range)).toBe('N');
    expect(flagNumber(3.4, range)).toBe('L');
    expect(flagNumber(2.4, range)).toBe('LL');
    expect(flagNumber(5.1, range)).toBe('H');
    expect(flagNumber(7, range)).toBe('HH');
    expect(flagNumber(7, null)).toBeNull();
    expect(flagNumber(7, r({}))).toBeNull();
    expect(flagNumber(7, r({ high: 5 }))).toBe('H');
  });

  it('flags text answers case-insensitively', () => {
    expect(flagText(' manfiy ', r({ normalText: 'Manfiy' }))).toBe('N');
    expect(flagText('Musbat', r({ normalText: 'Manfiy' }))).toBe('A');
    expect(flagText('Musbat', null)).toBeNull();
  });

  it('formats the reference and parses typed numbers', () => {
    expect(formatReference(3.5, 5, null)).toBe('3.5 – 5');
    expect(formatReference(null, 5, null)).toBe('≤ 5');
    expect(formatReference(1.25, null, null, 1)).toBe('≥ 1.3');
    expect(formatReference(null, null, 'Manfiy')).toBe('Manfiy');
    expect(parseNumber('12,5')).toBe(12.5);
    expect(parseNumber(' 1 200 ')).toBe(1200);
    expect(parseNumber('-0.5')).toBe(-0.5);
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('1e5')).toBeNull();
  });
});
