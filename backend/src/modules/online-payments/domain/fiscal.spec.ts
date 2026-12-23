import { FiscalLine, missingFiscalCodes, paymeDetail, readFiscalData, splitAmount } from './fiscal';

const line = (o: Partial<FiscalLine> = {}): FiscalLine => ({ name: 'Test', price: 100, quantity: 1, amount: 100, code: '1'.repeat(17), packageCode: '123', ...o });
const sum = (items: { price: number; count: number }[]) => items.reduce((s, i) => s + i.price * i.count, 0);

describe('splitAmount', () => {
  it('always adds up to the amount', () => {
    expect(splitAmount(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(splitAmount(10_000, [3333, 3333, 3334]).reduce((a, b) => a + b)).toBe(10_000);
    expect(splitAmount(0, [1, 2])).toEqual([0, 0]);
    expect(splitAmount(5, [0, 0])).toEqual([0, 0]);
  });
});

describe('paymeDetail', () => {
  it('keeps the quantity of a line charged in full', () => {
    expect(paymeDetail([line({ quantity: 3, amount: 300 })], 300, 12).items).toEqual([{ title: 'Test', price: 10_000, count: 3, code: '1'.repeat(17), package_code: '123', vat_percent: 12 }]);
  });

  it('spreads a part payment and leaves out free lines', () => {
    const { items } = paymeDetail([line({ quantity: 2, amount: 200 }), line({ amount: 100 }), line({ price: 0, amount: 0 })], 100, 0);
    expect(items).toHaveLength(2);
    expect(items.every((i) => i.count === 1)).toBe(true);
    expect(sum(items)).toBe(10_000);
  });
});

describe('missingFiscalCodes', () => {
  it('names charged services without both codes once', () => {
    expect(missingFiscalCodes([line(), line({ name: 'A', code: null }), line({ name: 'A', packageCode: null }), line({ name: 'Free', amount: 0, code: null })])).toEqual(['A']);
  });
});

describe('readFiscalData', () => {
  const data = { receipt_id: 121, status_code: 0, message: 'accepted', terminal_id: 'EP000000000025', fiscal_sign: '800031554082', qr_code_url: 'https://ofd.soliq.uz/check?t=EP1', date: '20220706221021' };

  it('reads the documented example', () => {
    expect(readFiscalData({ type: 'PERFORM', fiscal_data: data })).toEqual({
      type: 'PERFORM', statusCode: 0, message: 'accepted', receiptId: '121', terminalId: 'EP000000000025', fiscalSign: '800031554082', url: data.qr_code_url, fiscalDate: '20220706221021',
    });
  });

  it('names a bad parameter and drops an address that is not a web page', () => {
    expect(readFiscalData({ type: 'X', fiscal_data: data })).toEqual({ bad: 'type' });
    expect(readFiscalData({ type: 'CANCEL' })).toEqual({ bad: 'fiscal_data' });
    expect(readFiscalData({ type: 'CANCEL', fiscal_data: { ...data, qr_code_url: 'javascript:alert(1)' } })).toMatchObject({ url: null });
  });
});
