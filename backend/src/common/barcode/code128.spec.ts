import { CODE128_PATTERNS, code128ModuleCount, code128Values, code128Widths } from './code128';

describe('code128', () => {
  it('has 107 patterns of 11 modules (stop 13), all different', () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    CODE128_PATTERNS.forEach((p, i) => expect([...p].reduce((a, b) => a + Number(b), 0)).toBe(i === 106 ? 13 : 11));
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
  });

  it('computes the check symbol: (104 + Σ value × position) mod 103', () => {
    // P=48 J=42 J=42 1=17 2=18 3=19 C=35 → 104+48+84+126+68+90+114+245 = 879, 879 mod 103 = 55
    const values = code128Values('PJJ123C');
    expect(values[0]).toBe(104);
    expect(values[values.length - 2]).toBe(55);
    expect(values[values.length - 1]).toBe(106);
  });

  it('starts with a bar, alternates and has the expected width', () => {
    const widths = code128Widths('N2612190001');
    expect(widths.length % 2).toBe(1); // ends with the stop bar
    expect(code128ModuleCount('N2612190001')).toBe(11 * (11 + 2) + 13);
  });

  it('refuses characters outside printable ASCII', () => {
    expect(() => code128Values('ʻ')).toThrow();
    expect(() => code128Values('')).toThrow();
  });
});
