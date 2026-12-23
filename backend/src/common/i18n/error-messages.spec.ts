import { translateError } from './error-messages';

describe('translateError', () => {
  it('translates a known message to Uzbek and Russian', () => {
    const en = 'Finish the current patient before starting the next one';
    expect(translateError('uz', en)).toBe('Avval joriy bemorning qabulini yakunlang');
    expect(translateError('uz-cyrl', en)).toBe('Avval joriy bemorning qabulini yakunlang');
    expect(translateError('ru', en)).toBe('Сначала завершите приём текущего пациента');
    expect(translateError('en', en)).toBe(en);
  });

  it('carries names and amounts over, and translates status codes', () => {
    expect(translateError('uz', 'Doctor Aliyev Anvar does not provide "EKG"')).toBe('Shifokor Aliyev Anvar «EKG» xizmatini ko‘rsatmaydi');
    expect(translateError('uz', 'Amount exceeds remaining balance (75000)')).toBe('Summa qolgan qarzdan katta (75000)');
    expect(translateError('ru', 'Payment is CANCELLED')).toBe('Статус платежа: отменён');
  });

  it('prefers the exact message to a pattern that also matches', () => {
    expect(translateError('uz', 'Payment is already fully paid')).toBe('To‘lov to‘liq to‘langan');
    expect(translateError('uz', 'Contract is not activated yet')).toBe('Shartnoma hali faollashtirilmagan');
  });

  it('returns an unknown or already Uzbek message unchanged', () => {
    expect(translateError('ru', 'Tahlil topilmadi')).toBe('Tahlil topilmadi');
    expect(translateError('uz', 'Something new $& {0}')).toBe('Something new $& {0}');
  });
});
