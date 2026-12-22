import { allocatePackagePrice, sameServiceSet } from './package-pricing';

describe('package pricing', () => {
  it('splits in proportion and always adds up to the package price', () => {
    expect(allocatePackagePrice(90000, [50000, 30000, 20000])).toEqual([45000, 27000, 18000]);
    const odd = allocatePackagePrice(100000, [33333, 33333, 33334]);
    expect(odd.reduce((a, b) => a + b, 0)).toBe(100000);
    expect(allocatePackagePrice(100, [1, 1, 1])).toEqual([33, 33, 34]);
    expect(allocatePackagePrice(100.5, [1, 1, 1])).toEqual([33.5, 33.5, 33.5]);
    expect(allocatePackagePrice(100000, [200000, 160000])).toEqual([55556, 44444]);
    expect(allocatePackagePrice(1000, [0, 0])).toEqual([500, 500]);
    expect(allocatePackagePrice(0, [10, 20])).toEqual([0, 0]);
    expect(allocatePackagePrice(5, [])).toEqual([]);
  });

  it('checks the service set', () => {
    expect(sameServiceSet(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameServiceSet(['a', 'b'], ['a'])).toBe(false);
    expect(sameServiceSet(['a', 'b'], ['a', 'a'])).toBe(false);
  });
});
