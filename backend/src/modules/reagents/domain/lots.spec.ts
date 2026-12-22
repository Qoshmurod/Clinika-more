import { daysLeft, expiryLevel, fefoConsume } from './lots';

describe('reagent lots', () => {
  const lots = [
    { id: 'a', expiresOn: '2027-01-10', remaining: 2 },
    { id: 'b', expiresOn: '2027-03-01', remaining: 5 },
    { id: 'c', expiresOn: '2027-06-01', remaining: 1.5 },
  ];

  it('takes from the earliest expiry first', () => {
    expect(fefoConsume(lots, 3.25)).toEqual({ takes: [{ id: 'a', quantity: 2 }, { id: 'b', quantity: 1.25 }], untracked: 0 });
  });

  it('takes a chosen lot first (an expired batch being written off)', () => {
    expect(fefoConsume(lots, 2, 'c')).toEqual({ takes: [{ id: 'c', quantity: 1.5 }, { id: 'a', quantity: 0.5 }], untracked: 0 });
  });

  it('reports what the lots cannot cover as untracked', () => {
    expect(fefoConsume(lots, 10)).toEqual({ takes: [{ id: 'a', quantity: 2 }, { id: 'b', quantity: 5 }, { id: 'c', quantity: 1.5 }], untracked: 1.5 });
    expect(fefoConsume([], 0.004)).toEqual({ takes: [], untracked: 0.004 });
  });

  it('avoids float dust', () => {
    expect(fefoConsume([{ id: 'x', expiresOn: '2027-01-01', remaining: 0.3 }], 0.1 + 0.2)).toEqual({ takes: [{ id: 'x', quantity: 0.3 }], untracked: 0 });
  });

  it('grades expiry', () => {
    expect(expiryLevel('2026-12-21', '2026-12-22')).toBe(2);
    expect(expiryLevel('2026-12-22', '2026-12-22')).toBe(1);
    expect(expiryLevel('2027-01-21', '2026-12-22')).toBe(1);
    expect(expiryLevel('2027-01-22', '2026-12-22')).toBe(0);
    expect(daysLeft('2027-01-01', '2026-12-22')).toBe(10);
  });
});
