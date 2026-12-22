import { alertToSend, BALANCE_LEVEL, contractBalance } from './contract-balance';

describe('contract balance', () => {
  it('no amount means no limit', () => {
    expect(contractBalance(null, 5_000_000, 80)).toBeNull();
  });

  it('computes remaining, percent and level', () => {
    expect(contractBalance(10_000_000, 2_500_000, 80)).toEqual({ amountLimit: 10_000_000, used: 2_500_000, remaining: 7_500_000, usedPercent: 25, level: 0 });
    expect(contractBalance(10_000_000, 8_000_000, 80)?.level).toBe(BALANCE_LEVEL.LOW);
    expect(contractBalance(10_000_000, 7_999_999, 80)?.level).toBe(BALANCE_LEVEL.OK);
    expect(contractBalance(10_000_000, 10_000_000, 80)).toMatchObject({ remaining: 0, usedPercent: 100, level: BALANCE_LEVEL.EXHAUSTED });
    expect(contractBalance(10_000_000, 12_345_678.9, 80)).toMatchObject({ remaining: -2_345_678.9, usedPercent: 123.5, level: 2 });
  });

  it('a zero amount is used up at once', () => {
    expect(contractBalance(0, 0, 80)?.level).toBe(BALANCE_LEVEL.EXHAUSTED);
  });

  it('sends each alert once, only on a rise', () => {
    expect(alertToSend(1, 0)).toBe(1);
    expect(alertToSend(2, 0)).toBe(2);
    expect(alertToSend(2, 1)).toBe(2);
    expect(alertToSend(1, 1)).toBeNull();
    expect(alertToSend(1, 2)).toBeNull();
    expect(alertToSend(0, 0)).toBeNull();
  });
});
