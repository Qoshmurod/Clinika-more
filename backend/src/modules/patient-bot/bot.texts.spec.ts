import { resultButtonLabel } from './bot-conversation';
import { botText, buttonOf } from './bot.texts';

describe('bot texts', () => {
  it('menu buttons are recognised in both languages', () => {
    expect(buttonOf(botText('uz', 'btnMyResults'))).toBe('myResults');
    expect(buttonOf(botText('ru', 'btnMyResults'))).toBe('myResults');
    expect(buttonOf(botText('ru', 'btnSearch'))).toBe('search');
    expect(buttonOf(botText('uz', 'btnLanguage'))).toBe('language');
    expect(buttonOf(botText('ru', 'btnLogout'))).toBe('logout');
    expect(buttonOf('Salom')).toBeNull();
  });

  it('fills placeholders and falls back to Uzbek without a language', () => {
    expect(botText(null, 'searchFound', { names: 'Karimov Aziz' })).toBe('Bemor: Karimov Aziz');
    expect(botText('ru', 'resultsHeader', { count: 3 })).toContain('3');
    expect(botText('uz', 'retracted', { title: 'Qon tahlili' })).toContain('«Qon tahlili»');
  });

  it('result buttons stay short', () => {
    expect(resultButtonLabel('12.11.2026', 'Umumiy qon tahlili', { lastName: 'Karimov', firstName: 'Aziz' })).toBe(
      '12.11.2026 · Umumiy qon tahlili · Karimov A.',
    );
    const long = resultButtonLabel('12.11.2026', 'x'.repeat(80), { lastName: 'Karimov', firstName: 'Aziz' });
    expect(long).toHaveLength(60);
    expect(long.endsWith('…')).toBe(true);
  });
});
