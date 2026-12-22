import { applyMovement, stockAlertToSend, stockLevel } from './stock-level';

describe('reagent stock level', () => {
  it('is out at zero, low at or below the minimum, ok above it', () => {
    expect(stockLevel(0, 5)).toBe(2);
    expect(stockLevel(5, 5)).toBe(1);
    expect(stockLevel(5.001, 5)).toBe(0);
    expect(stockLevel(1, 0)).toBe(0);
    expect(stockLevel(0, 0)).toBe(2);
  });

  it('applies IN, OUT and ADJUST with 3 decimals', () => {
    expect(applyMovement(1.1, 'IN', 0.2)).toEqual({ change: 0.2, balance: 1.3 });
    expect(applyMovement(10, 'OUT', 2.5)).toEqual({ change: -2.5, balance: 7.5 });
    expect(applyMovement(10, 'ADJUST', 8)).toEqual({ change: -2, balance: 8 });
    expect(applyMovement(3, 'ADJUST', 5)).toEqual({ change: 2, balance: 5 });
  });

  it('refuses taking more than in stock and movements that change nothing', () => {
    expect(applyMovement(2, 'OUT', 3)).toEqual({ error: 'NOT_ENOUGH' });
    expect(applyMovement(2, 'OUT', 2)).toEqual({ change: -2, balance: 0 });
    expect(applyMovement(4, 'ADJUST', 4)).toEqual({ error: 'NO_CHANGE' });
  });

  it('alerts once per level rise', () => {
    expect(stockAlertToSend(1, 0)).toBe(1);
    expect(stockAlertToSend(1, 1)).toBeNull();
    expect(stockAlertToSend(2, 1)).toBe(2);
    expect(stockAlertToSend(0, 2)).toBeNull();
    expect(stockAlertToSend(1, 2)).toBeNull();
  });
});
