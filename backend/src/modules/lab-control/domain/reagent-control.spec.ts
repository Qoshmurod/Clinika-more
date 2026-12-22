import { countDiff, daysBetween, exactUse, expectedUse, mediumPerTest, mediumUnitDivisor, normDeduction, normGiveBack, roundedWant, roundNorm, secondPersonOk, shortagePercent } from './reagent-control';
import { roundQty } from '../../reagents/domain/stock-level';

describe('reagent control', () => {
  it('deducts the norm up to the stock', () => {
    expect(normDeduction(12.5, 100)).toEqual({ deducted: 12.5, shortfall: 0 });
    expect(normDeduction(12.5, 10)).toEqual({ deducted: 10, shortfall: 2.5 });
    expect(normDeduction(5, 0)).toEqual({ deducted: 0, shortfall: 5 });
    expect(normDeduction(0, 10)).toEqual({ deducted: 0, shortfall: 0 });
  });

  it('sums the expected use without float noise', () => {
    expect(expectedUse([{ amount: 0.1, tests: 3 }, { amount: 2, tests: 4 }])).toBe(8.3);
  });

  it('counts differences and shortage percent', () => {
    expect(countDiff(100, 97.5)).toBe(-2.5);
    expect(shortagePercent(100, 97.5)).toBe(2.5);
    expect(shortagePercent(100, 103)).toBe(0);
    expect(shortagePercent(0, 0)).toBe(0);
  });

  it('needs a second person', () => {
    expect(secondPersonOk('a', { id: 'a', isSuperAdmin: false })).toBe(false);
    expect(secondPersonOk('a', { id: 'b', isSuperAdmin: false })).toBe(true);
    expect(secondPersonOk('a', { id: 'a', isSuperAdmin: true })).toBe(true);
  });

  it('lists days', () => {
    expect(daysBetween('2026-02-27', '2026-03-02')).toEqual(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']);
    expect(daysBetween('2026-03-02', '2026-03-01')).toEqual([]);
    expect(daysBetween('2026-01-01', '2026-12-31', 3)).toHaveLength(3);
  });
});

describe('warehouse norms', () => {
  it('converts dry culture medium to the stock unit', () => {
    expect(mediumUnitDivisor('kg')).toBe(1000);
    expect(mediumUnitDivisor('кг.')).toBe(1000);
    expect(mediumUnitDivisor('гр')).toBe(1);
    expect(mediumUnitDivisor('dona')).toBeNull();
    // Lactose broth (Eijkman): 0.035 l per test, 28.5 g/l, 6 tests -> 5.985 g -> 0.005985 kg
    const perTest = mediumPerTest(0.035, 28.5, 1000);
    expect(roundNorm(perTest * 6)).toBe(0.005985);
  });

  it('counts control runs like patient tests', () => {
    expect(exactUse([{ perTest: 0.008, tests: 90, controls: 6 }])).toBe(0.768);
    expect(exactUse([{ perTest: 0.01, tests: 3, controls: 0 }, { perTest: 0.01, tests: 0, controls: 2 }])).toBe(0.05);
  });

  it('never loses small daily amounts to rounding', () => {
    // 0.00013 kg a day: nothing on day 1-3, then the rounded total catches up
    let exact = 0;
    let accounted = 0;
    const taken: number[] = [];
    for (let d = 0; d < 8; d++) {
      exact += 0.00013;
      const want = roundedWant(exact, accounted);
      accounted = roundQty(accounted + want);
      taken.push(want);
    }
    expect(roundQty(taken.reduce((a, b) => a + b, 0))).toBe(roundQty(0.00013 * 8));
    expect(roundedWant(1.2345, 1.234)).toBe(0.001);
    expect(roundedWant(1, 1.5)).toBe(0);
  });
});

describe('normGiveBack', () => {
  it('gives nothing back when the use did not drop', () => {
    expect(normGiveBack(1.5, 1.5, 0, 1.5)).toEqual({ total: 0, fromShortfall: 0, toStock: 0 });
    expect(normGiveBack(2, 1.5, 0, 1.5).total).toBe(0);
  });

  it('clears the shortfall first, then returns to stock', () => {
    expect(normGiveBack(1, 1.6, 0.2, 1.4)).toEqual({ total: 0.6, fromShortfall: 0.2, toStock: 0.4 });
  });

  it('never returns more than the day deducted', () => {
    expect(normGiveBack(0, 5, 0, 1)).toEqual({ total: 1, fromShortfall: 0, toStock: 1 });
  });
});
