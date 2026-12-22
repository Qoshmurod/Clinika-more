import { hasMaxDecimals } from './decimal-places.validator';

describe('hasMaxDecimals', () => {
  it('accepts up to the given decimals', () => {
    expect(hasMaxDecimals(0.008, 6)).toBe(true);
    expect(hasMaxDecimals(0.000133, 6)).toBe(true);
    expect(hasMaxDecimals(999999.123456, 6)).toBe(true);
    expect(hasMaxDecimals(28.5, 3)).toBe(true);
  });

  it('rejects more decimals, exponent forms and non-numbers without throwing', () => {
    expect(hasMaxDecimals(1e-7, 6)).toBe(false);
    expect(hasMaxDecimals(0.0001234, 6)).toBe(false);
    expect(hasMaxDecimals(Number.NaN, 3)).toBe(false);
    expect(hasMaxDecimals(Infinity, 3)).toBe(false);
    expect(hasMaxDecimals('1', 3)).toBe(false);
  });
});
