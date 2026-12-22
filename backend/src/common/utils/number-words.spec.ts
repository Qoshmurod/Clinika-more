import { moneyInUzWords, numberToUzWords } from './number-words';

describe('Uzbek number words', () => {
  it('spells numbers', () => {
    expect(numberToUzWords(0)).toBe('nol');
    expect(numberToUzWords(7)).toBe('yetti');
    expect(numberToUzWords(15)).toBe('o‘n besh');
    expect(numberToUzWords(100)).toBe('bir yuz');
    expect(numberToUzWords(1000)).toBe('bir ming');
    expect(numberToUzWords(1_250_000)).toBe('bir million ikki yuz ellik ming');
    expect(numberToUzWords(2_000_045)).toBe('ikki million qirq besh');
    expect(numberToUzWords(999_999)).toBe('to‘qqiz yuz to‘qson to‘qqiz ming to‘qqiz yuz to‘qson to‘qqiz');
  });

  it('spells money with tiyin', () => {
    expect(moneyInUzWords(150000)).toBe('bir yuz ellik ming so‘m');
    expect(moneyInUzWords(1500.5)).toBe('bir ming besh yuz so‘m 50 tiyin');
    expect(moneyInUzWords(-20)).toBe('minus yigirma so‘m');
  });
});
