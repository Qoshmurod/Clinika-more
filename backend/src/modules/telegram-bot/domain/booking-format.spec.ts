import { dayLabel, parsePersonName, whenLabel } from './booking-format';

describe('booking texts', () => {
  it('names the weekday of the calendar day', () => {
    expect(dayLabel('uz', '2026-12-23')).toBe('23.12.2026, chorshanba');
    expect(dayLabel('ru', '2026-12-27')).toBe('27.12.2026, воскресенье');
    expect(dayLabel(null, '2026-12-21')).toBe('21.12.2026, dushanba');
  });

  it('shows the time of the clinic, not of the server', () => {
    expect(whenLabel('uz', new Date('2026-12-22T20:30:00Z'), 'Asia/Tashkent')).toBe('23.12.2026, chorshanba, 01:30');
  });

  it('accepts a last and first name only', () => {
    expect(parsePersonName('  Karimov   Aziz ')).toBe('Karimov Aziz');
    expect(parsePersonName('Oʻrinov Gʻayrat Anvar oʻgʻli')).toBe('Oʻrinov Gʻayrat Anvar oʻgʻli');
    expect(parsePersonName('Каримова Нигора')).toBe('Каримова Нигора');
    for (const bad of ['Aziz', 'Karimov Aziz 1990', '/start now', 'http://a.b c', 'a b', `${'x'.repeat(60)} ${'y'.repeat(60)}`]) expect(parsePersonName(bad)).toBeNull();
  });
});
