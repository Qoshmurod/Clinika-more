import { canonicalPhone, phoneTail, samePhone } from './phone.util';

describe('phone util', () => {
  it.each(['+998 90 123-45-67', '998901234567', '90 123 45 67', '(90) 1234567'])('%s → 998901234567', (raw) => {
    expect(canonicalPhone(raw)).toBe('998901234567');
  });

  it('keeps other countries as typed', () => {
    expect(canonicalPhone('+7 912 345 67 89')).toBe('79123456789');
    expect(canonicalPhone(null)).toBe('');
  });

  it('the 9-digit tail is the same for an Uzbek and a Russian number — samePhone is not', () => {
    expect(phoneTail('+998 12 345 67 89')).toBe(phoneTail('+7 912 345 67 89'));
    expect(samePhone('+998 12 345 67 89', '+7 912 345 67 89')).toBe(false);
    expect(samePhone('+998901234567', '90 123 45 67')).toBe(true);
  });

  it('empty or short numbers never match', () => {
    expect(samePhone('', '')).toBe(false);
    expect(samePhone('12345', '12345')).toBe(false);
  });
});
