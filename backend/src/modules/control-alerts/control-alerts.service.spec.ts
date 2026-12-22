import { actorText, controlAlertText } from './control-alerts.service';

describe('controlAlertText', () => {
  it('lists the facts, skips empty ones, adds who and when', () => {
    const text = controlAlertText(
      'PAYMENT_REFUND',
      [
        { label: 'Chek', value: 'R-251219-0001' },
        { label: 'Summa', value: '150 000 so‘m' },
        { label: 'Sabab', value: '' },
        { label: 'Bemor', value: null },
      ],
      actorText({ firstName: 'Ali', lastName: 'Valiyev', login: 'kassir1' }),
      '19.12.2026 18:00',
    );
    expect(text).toBe('💸 Pul qaytarildi\nChek: R-251219-0001\nSumma: 150 000 so‘m\nKim: Valiyev Ali (kassir1)\nVaqt: 19.12.2026 18:00');
  });

  it('works without an actor (system jobs)', () => {
    expect(controlAlertText('ANALYZER_GAP', [{ label: 'Farq', value: 3 }], null, 't')).toBe('🔬 Analizator: ro‘yxatdan o‘tmagan tahlillar\nFarq: 3\nVaqt: t');
  });
});
