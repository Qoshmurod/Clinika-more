import { aggregateBalance, averagePrice, sumOf } from './balance';

describe('yearly balance', () => {
  it('splits flows by month and kind and closes the balance', () => {
    const b = aggregateBalance(1052, [
      { month: 1, type: 'IN', source: null, change: 5760 },
      { month: 1, type: 'OUT', source: 'NORM', change: -400.5 },
      { month: 2, type: 'IN', source: null, change: 1920 },
      { month: 2, type: 'OUT', source: null, change: -10 },
      { month: 2, type: 'OUT', source: 'WRITEOFF', change: -96 },
      { month: 3, type: 'ADJUST', source: 'INVENTORY', change: -12.25 },
      { month: 3, type: 'ADJUST', source: null, change: 1 },
    ]);
    expect(b.received.slice(0, 3)).toEqual([5760, 1920, 0]);
    expect(b.used.slice(0, 3)).toEqual([400.5, 106, 0]);
    expect(b.normUsed).toBe(400.5);
    expect(b.manualUsed).toBe(10);
    expect(b.writtenOff).toBe(96);
    expect(b.inventoryDiff).toBe(-12.25);
    expect(b.otherAdjust).toBe(1);
    expect(b.closing).toBe(1052 + 7680 - 506.5 - 12.25 + 1);
  });

  it('ignores months out of range', () => {
    expect(aggregateBalance(5, [{ month: 13, type: 'IN', source: null, change: 1 }]).closing).toBe(5);
  });
});

describe('daily balance', () => {
  it('uses one column per day of the month', () => {
    const b = aggregateBalance(10, [
      { month: 1, type: 'OUT', source: 'NORM', change: -2 },
      { month: 31, type: 'OUT', source: null, change: -1 },
      { month: 32, type: 'IN', source: null, change: 100 },
    ], 31);
    expect(b.used).toHaveLength(31);
    expect(b.used[0]).toBe(2);
    expect(b.used[30]).toBe(1);
    expect(b.closing).toBe(7);
  });
});

describe('prices', () => {
  it('averages priced receipts by quantity', () => {
    expect(averagePrice([{ quantity: 1, unitPrice: 600000 }, { quantity: 3, unitPrice: 620000 }])).toBe(615000);
  });

  it('is null without a priced receipt, and skips bad rows', () => {
    expect(averagePrice([])).toBeNull();
    expect(averagePrice([{ quantity: 0, unitPrice: 5 }])).toBeNull();
  });

  it('sums to 2 decimals, null without a price', () => {
    expect(sumOf(0.21, 604612)).toBe(126968.52);
    expect(sumOf(5, null)).toBeNull();
  });
});

describe('norm given back', () => {
  it('lowers the usage, not the receipts', () => {
    const b = aggregateBalance(10, [
      { month: 1, type: 'OUT', source: 'NORM', change: -3 },
      { month: 1, type: 'IN', source: 'NORM', change: 1 },
    ]);
    expect(b.received[0]).toBe(0);
    expect(b.used[0]).toBe(2);
    expect(b.normUsed).toBe(2);
    expect(b.closing).toBe(8);
  });
});
