import { deliveryOf, mayText, retryAt, smsPhone, smsText } from './sms-rules';

describe('SMS rules', () => {
  it('sends only in the daytime of the clinic', () => {
    // Tashkent is UTC+5
    expect(mayText(new Date('2026-12-22T02:59:00Z'), 'Asia/Tashkent')).toBe(false);
    expect(mayText(new Date('2026-12-22T03:00:00Z'), 'Asia/Tashkent')).toBe(true);
    expect(mayText(new Date('2026-12-22T15:59:00Z'), 'Asia/Tashkent')).toBe(true);
    expect(mayText(new Date('2026-12-22T16:00:00Z'), 'Asia/Tashkent')).toBe(false);
  });

  it('takes Uzbek numbers only', () => {
    expect(smsPhone('+998 90 123-45-67')).toBe('998901234567');
    expect(smsPhone('90 123 45 67')).toBe('998901234567');
    expect(smsPhone('+7 912 345 67 89')).toBeNull();
    expect(smsPhone(null)).toBeNull();
  });

  it('fills the template and keeps it in the short alphabet', () => {
    expect(smsText('{clinic}: so‘nggi  natija — tayyor {x}', { clinic: 'Shifo' })).toBe("Shifo: so'nggi natija - tayyor {x}");
  });

  it('waits longer after every failure', () => {
    const now = new Date(0);
    expect([1, 2, 3].map((n) => retryAt(now, n).getTime() / 60_000)).toEqual([1, 2, 4]);
  });

  it('reads the gateway states', () => {
    expect(['DELIVERED', 'DELIVRD', 'EXPIRED', 'WAITING', ''].map(deliveryOf)).toEqual(['DELIVERED', 'DELIVERED', 'FAILED', null, null]);
  });
});
