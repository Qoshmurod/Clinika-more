import { deltaLimits, DeltaRule } from './delta-rule';

const now = new Date('2026-06-30T10:00:00Z');
const rule = (over: Partial<DeltaRule> = {}): DeltaRule => ({ deltaPercent: 20, deltaAbsolute: null, deltaDays: null, deltaAnswer: false, ...over });
const previous = { date: new Date('2026-06-20T10:00:00Z'), unit: 'g/l', isNumber: true };

describe('deltaLimits', () => {
  it('gives the limits the laboratory set, and nothing when it set none', () => {
    expect(deltaLimits(rule({ deltaAbsolute: 3 }), previous, 'g/l', now)).toEqual({ percent: 20, absolute: 3, answer: false });
    expect(deltaLimits(rule({ deltaPercent: null }), previous, 'g/l', now)).toBeNull();
  });

  it('does not compare with a result that is too old or in another unit', () => {
    expect(deltaLimits(rule({ deltaDays: 10 }), previous, 'g/l', now)).not.toBeNull();
    expect(deltaLimits(rule({ deltaDays: 9 }), previous, 'g/l', now)).toBeNull();
    expect(deltaLimits(rule(), previous, 'mg/l', now)).toBeNull();
    expect(deltaLimits(rule(), previous, null, now)).toBeNull();
  });

  it('answers in words are compared only when asked for', () => {
    const answer = { ...previous, unit: null, isNumber: false };
    expect(deltaLimits(rule(), answer, null, now)).toBeNull();
    expect(deltaLimits(rule({ deltaAnswer: true }), answer, null, now)).toEqual({ percent: null, absolute: null, answer: true });
  });
});
