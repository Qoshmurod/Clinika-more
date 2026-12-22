import { staffUsage } from './staff-usage';

describe('staffUsage', () => {
  const norms = [
    { serviceId: 's1', reagentId: 'kit', amount: 0.008, mediumLiters: null, powderGramsPerLiter: null, unit: 'набор' },
    { serviceId: 's1', reagentId: 'cotton', amount: 0.001, mediumLiters: null, powderGramsPerLiter: null, unit: 'kg' },
    { serviceId: 's2', reagentId: 'cotton', amount: 0.001, mediumLiters: null, powderGramsPerLiter: null, unit: 'kg' },
    // 0.035 L × 28.5 g/L, stock in kg → 0.0009975 kg per test
    { serviceId: 's3', reagentId: 'eijkman', amount: 0.000998, mediumLiters: 0.035, powderGramsPerLiter: 28.5, unit: 'kg' },
  ];

  it('multiplies each person’s analyses and controls by the norm, per service and in total', () => {
    const out = staffUsage(
      [
        { userId: 'a', serviceId: 's1', tests: 100, controls: 2 },
        { userId: 'a', serviceId: 's2', tests: 10, controls: 0 },
        { userId: 'b', serviceId: 's3', tests: 6, controls: 0 },
        { userId: null, serviceId: 's1', tests: 5, controls: 0 },
        { userId: 'c', serviceId: 's1', tests: 0, controls: 0 },
      ],
      norms,
    );
    expect(out.map((p) => p.userId)).toEqual(['a', 'b', null]);
    const a = out[0];
    expect(a.tests).toBe(110);
    expect(a.controls).toBe(2);
    expect(a.services[0].reagents).toEqual([
      { reagentId: 'kit', perTest: 0.008, tests: 100, used: 0.816 },
      { reagentId: 'cotton', perTest: 0.001, tests: 100, used: 0.102 },
    ]);
    expect(a.totals).toEqual([
      { reagentId: 'kit', used: 0.816 },
      { reagentId: 'cotton', used: 0.112 },
    ]);
    expect(out[1].totals).toEqual([{ reagentId: 'eijkman', used: 0.005985 }]);
  });

  it('lists a service without norms with no reagents', () => {
    const out = staffUsage([{ userId: 'a', serviceId: 'x', tests: 3, controls: 0 }], norms);
    expect(out[0].services).toMatchObject([{ serviceId: 'x', tests: 3, controls: 0, reagents: [] }]);
  });

  it('counts a later stage only for the tests that reached it; controls go through every stage', () => {
    const staged = [
      { serviceId: 'sal', reagentId: 'peptone', amount: 0.2, mediumLiters: null, powderGramsPerLiter: null, unit: 'kg', stage: 1 },
      { serviceId: 'sal', reagentId: 'ss', amount: 0.1, mediumLiters: null, powderGramsPerLiter: null, unit: 'kg', stage: 2 },
      { serviceId: 'sal', reagentId: 'kligler', amount: 0.01, mediumLiters: null, powderGramsPerLiter: null, unit: 'kg', stage: 3 },
    ];
    const out = staffUsage(
      [
        { userId: 'a', serviceId: 'sal', tests: 6, controls: 0, reached: 1 },
        { userId: 'a', serviceId: 'sal', tests: 3, controls: 0, reached: 2 },
        { userId: 'a', serviceId: 'sal', tests: 1, controls: 0 },
        { userId: 'a', serviceId: 'sal', tests: 0, controls: 2 },
      ],
      staged,
    );
    const r = out[0].services[0].reagents;
    expect(out[0].tests).toBe(10);
    expect(r.map((x) => [x.reagentId, x.tests, x.used])).toEqual([
      ['peptone', 10, 2.4],
      ['ss', 4, 0.6],
      ['kligler', 1, 0.03],
    ]);
  });
});
