import { closingBalance, documentNumber, monthBounds, monthLabel, previousMonth, vatOf } from './statement';

describe('contract statement helpers', () => {
  it('computes month bounds and the previous month', () => {
    expect(monthBounds('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthBounds('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthBounds('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(previousMonth('2026-01-15')).toBe('2025-12');
    expect(previousMonth('2026-12-19')).toBe('2026-11');
    expect(monthLabel('2026-12')).toBe('2026-yil dekabr');
  });

  it('builds stable document numbers', () => {
    expect(documentNumber('DA', 'SH-2026/045', '2026-12')).toBe('DA-SH-2026-045-202612');
    expect(documentNumber('HF', '12', '2026-01')).toBe('HF-12-202601');
  });

  it('computes VAT and the closing balance', () => {
    expect(vatOf(112000, 12)).toBe(12000);
    expect(vatOf(100000, 0)).toBe(0);
    expect(closingBalance(1000, [{ debit: 500, credit: 0 }, { debit: 0, credit: 1200 }])).toBe(300);
  });
});
