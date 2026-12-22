/** Amounts in Uzbek (Latin) words for acts and invoices: 1 250 000 → "bir million ikki yuz ellik ming". */
const ONES = ['', 'bir', 'ikki', 'uch', 'to‘rt', 'besh', 'olti', 'yetti', 'sakkiz', 'to‘qqiz'];
const TENS = ['', 'o‘n', 'yigirma', 'o‘ttiz', 'qirq', 'ellik', 'oltmish', 'yetmish', 'sakson', 'to‘qson'];
const SCALES = ['', 'ming', 'million', 'milliard', 'trillion'];

const triple = (n: number): string[] => {
  const words: string[] = [];
  const h = Math.floor(n / 100);
  const t = Math.floor((n % 100) / 10);
  const o = n % 10;
  if (h) words.push(ONES[h], 'yuz');
  if (t) words.push(TENS[t]);
  if (o) words.push(ONES[o]);
  return words;
};

export const numberToUzWords = (value: number): string => {
  const n = Math.floor(Math.abs(value));
  if (n === 0) return 'nol';
  const groups: number[] = [];
  for (let rest = n; rest > 0; rest = Math.floor(rest / 1000)) groups.push(rest % 1000);
  const words: string[] = [];
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    if (!groups[i]) continue;
    words.push(...triple(groups[i]));
    if (SCALES[i]) words.push(SCALES[i]);
  }
  return (value < 0 ? 'minus ' : '') + words.join(' ');
};

/** "bir million ikki yuz ellik ming so‘m 50 tiyin" (tiyin only when there are any). */
export const moneyInUzWords = (value: number): string => {
  const abs = Math.abs(value);
  const sum = Math.floor(abs + 1e-9);
  const tiyin = Math.round((abs - sum) * 100);
  const text = `${numberToUzWords(sum)} so‘m${tiyin ? ` ${String(tiyin).padStart(2, '0')} tiyin` : ''}`;
  return value < 0 ? `minus ${text}` : text;
};
