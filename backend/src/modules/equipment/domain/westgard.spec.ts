import { evaluateWestgard, zScore } from './westgard';

describe('Westgard rules', () => {
  it('computes z', () => {
    expect(zScore(110, 100, 5)).toBe(2);
    expect(zScore(110, 100, 0)).toBe(0);
  });

  it('flags single values', () => {
    expect(evaluateWestgard(0.5, [])).toEqual({ status: 'OK', rules: [] });
    expect(evaluateWestgard(2.5, [])).toEqual({ status: 'WARNING', rules: ['1-2s'] });
    expect(evaluateWestgard(-3.2, []).rules).toContain('1-3s');
  });

  it('flags runs', () => {
    expect(evaluateWestgard(2.3, [2.1]).rules).toEqual(['2-2s']);
    expect(evaluateWestgard(2.3, [-2.1]).rules).toEqual(['R-4s']);
    expect(evaluateWestgard(1.2, [1.5, 1.1, 1.3]).rules).toEqual(['4-1s']);
    expect(evaluateWestgard(0.2, [0.1, 0.5, 0.3, 0.9, 0.4, 0.2, 0.6, 0.1, 0.3]).rules).toEqual(['10x']);
    expect(evaluateWestgard(0.2, [0.1, 0.5, -0.3, 0.9, 0.4, 0.2, 0.6, 0.1, 0.3]).status).toBe('OK');
  });
});
