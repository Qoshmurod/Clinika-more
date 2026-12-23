import { freeSlots, toMinutes, toTime, visitLength } from './slots';

const day = { hours: { start: toMinutes('09:00'), end: toMinutes('12:00') }, breakTime: null, slotMinutes: 30, lengthMinutes: 30, busy: [] };
const times = (over: Partial<Parameters<typeof freeSlots>[0]> = {}) => freeSlots({ ...day, ...over }).map(toTime);

describe('freeSlots', () => {
  it('fills the reception hours; the last visit ends by closing time', () => {
    expect(times()).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00', '11:30']);
    expect(times({ hours: { start: toMinutes('09:00'), end: toMinutes('10:15') } })).toEqual(['09:00', '09:30']);
  });

  it('is empty on a day off', () => {
    expect(times({ hours: null })).toEqual([]);
  });

  it('skips the break and bookings; touching ends do not overlap', () => {
    expect(times({ breakTime: { start: toMinutes('10:00'), end: toMinutes('10:30') }, busy: [{ start: toMinutes('11:00'), end: toMinutes('11:30') }] })).toEqual([
      '09:00',
      '09:30',
      '10:30',
      '11:30',
    ]);
  });

  it('a long visit needs all its slots free', () => {
    expect(times({ lengthMinutes: 60, busy: [{ start: toMinutes('10:00'), end: toMinutes('10:30') }] })).toEqual(['09:00', '10:30', '11:00']);
  });

  it('hides times that already passed', () => {
    expect(times({ notBefore: toMinutes('10:31') })).toEqual(['11:00', '11:30']);
  });
});

describe('visitLength', () => {
  it('rounds the service up to whole slots', () => {
    expect(visitLength(25, 15)).toBe(30);
    expect(visitLength(15, 15)).toBe(15);
    expect(visitLength(null, 20)).toBe(20);
    expect(visitLength(0, 20)).toBe(20);
  });
});
