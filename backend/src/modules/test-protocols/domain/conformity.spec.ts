import { formatMeasured, formatRequirement, numberConforms, parseMeasured, textConforms } from './conformity';

const req = (low: number | null, high: number | null, text: string | null = null) => ({ low, high, text });
const check = (raw: string, low: number | null, high: number | null) => numberConforms(parseMeasured(raw)!, req(low, high));

describe('conformity of a measured value', () => {
  it('reads plain, comma and below / above values', () => {
    expect(parseMeasured(' 12,5 ')).toEqual({ sign: null, value: 12.5 });
    expect(parseMeasured('<0.01')).toEqual({ sign: '<', value: 0.01 });
    expect(parseMeasured('> 300')).toEqual({ sign: '>', value: 300 });
    expect(parseMeasured('yo‘q')).toBeNull();
    expect(parseMeasured('<')).toBeNull();
    expect(formatMeasured({ sign: '<', value: 0.01 })).toBe('< 0.01');
  });

  it('counts the limits themselves as conforming', () => {
    expect(check('6', 6, 9)).toBe(true);
    expect(check('9', 6, 9)).toBe(true);
    expect(check('9.1', 6, 9)).toBe(false);
    expect(check('5.9', 6, 9)).toBe(false);
    expect(check('5', null, null)).toBeNull();
  });

  it('decides "<" and ">" only when the bound is enough', () => {
    expect(check('<0.01', null, 0.05)).toBe(true);
    expect(check('<0.05', null, 0.05)).toBe(true);
    expect(check('<0.1', null, 0.05)).toBeNull();
    expect(check('<1', 1, null)).toBe(false);
    expect(check('<7', 6, 9)).toBeNull();
    expect(check('>300', null, 100)).toBe(false);
    expect(check('>50', null, 100)).toBeNull();
    expect(check('>5', 3, null)).toBe(true);
    expect(check('>7', 6, 9)).toBeNull();
    expect(check('>9', 6, 9)).toBe(false);
  });

  it('compares text answers without case', () => {
    expect(textConforms('aniqlanmadi ', req(null, null, 'Aniqlanmadi'))).toBe(true);
    expect(textConforms('Aniqlandi', req(null, null, 'Aniqlanmadi'))).toBe(false);
    expect(textConforms('Aniqlandi', req(null, null))).toBeNull();
  });

  it('prints the requirement', () => {
    expect([formatRequirement(req(6, 9)), formatRequirement(req(null, 45)), formatRequirement(req(1, null)), formatRequirement(req(null, null))]).toEqual(['6 – 9', '≤ 45', '≥ 1', '']);
  });
});
