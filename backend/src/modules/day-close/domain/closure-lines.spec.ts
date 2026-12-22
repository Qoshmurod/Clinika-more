import { BadRequestException } from '@nestjs/common';
import { PaymentMethod, PaymentTransactionType } from '../../../common/constants/enums';
import { computeDayByMethod, DayClosePaymentLite, PAYMENT_LINE_LABEL, REFUND_LINE_LABEL, validateClosureLines } from './closure-lines';

const { CASH, CARD, TRANSFER, CONTRACT } = PaymentMethod;
const { PAYMENT, REFUND } = PaymentTransactionType;

const day: DayClosePaymentLite[] = [
  // single method → item lines allowed
  { paymentId: 'p1', dayByMethod: { CASH: 150000 }, items: [{ paymentItemId: 'i1', label: 'EKG' }, { paymentItemId: 'i2', label: 'UZI' }] },
  // mixed CASH + CARD → only payment lines
  { paymentId: 'p2', dayByMethod: { CASH: 70000, CARD: 50000 }, items: [{ paymentItemId: 'i3', label: 'MRT' }] },
  // unpaid contract created today
  { paymentId: 'p3', dayByMethod: { CONTRACT: 0 }, items: [{ paymentItemId: 'i4', label: 'Tahlil' }] },
];

describe('validateClosureLines', () => {
  it('resolves payment and item lines with labels', () => {
    expect(
      validateClosureLines(day, [
        { paymentId: 'p1', method: CASH, paymentItemId: 'i1', amount: 100000 },
        { paymentId: 'p1', method: CASH, paymentItemId: 'i2', amount: 50000 },
        { paymentId: 'p2', method: CASH, amount: 70000 },
        { paymentId: 'p2', method: CARD, paymentItemId: null, amount: 40000.5 },
      ]),
    ).toEqual([
      { paymentId: 'p1', method: CASH, paymentItemId: 'i1', amount: 100000, label: 'EKG' },
      { paymentId: 'p1', method: CASH, paymentItemId: 'i2', amount: 50000, label: 'UZI' },
      { paymentId: 'p2', method: CASH, paymentItemId: null, amount: 70000, label: PAYMENT_LINE_LABEL },
      { paymentId: 'p2', method: CARD, paymentItemId: null, amount: 40000.5, label: PAYMENT_LINE_LABEL },
    ]);
  });

  it('unknown payment → 400', () => {
    expect(() => validateClosureLines(day, [{ paymentId: 'nope', method: CASH, amount: 1 }])).toThrow(BadRequestException);
  });

  it('method not in dayByMethod → 400', () => {
    expect(() => validateClosureLines(day, [{ paymentId: 'p1', method: TRANSFER, amount: 1 }])).toThrow(BadRequestException);
  });

  it('item of another payment → 400', () => {
    expect(() => validateClosureLines(day, [{ paymentId: 'p1', method: CASH, paymentItemId: 'i3', amount: 1 }])).toThrow(BadRequestException);
  });

  it('item line on mixed-method payment → 400', () => {
    expect(() => validateClosureLines(day, [{ paymentId: 'p2', method: CASH, paymentItemId: 'i3', amount: 1000 }])).toThrow(BadRequestException);
  });

  it('a zero-net other method (refund floored to 0) does not make the payment mixed', () => {
    const refunded: DayClosePaymentLite[] = [
      { paymentId: 'p4', dayByMethod: { CASH: 90000, CARD: 0 }, items: [{ paymentItemId: 'i5', label: 'EKG' }] },
    ];
    expect(validateClosureLines(refunded, [{ paymentId: 'p4', method: CASH, paymentItemId: 'i5', amount: 90000 }])).toEqual([
      { paymentId: 'p4', method: CASH, paymentItemId: 'i5', amount: 90000, label: 'EKG' },
    ]);
  });

  it('sum per (payment, method) over limit → 400', () => {
    expect(() =>
      validateClosureLines(day, [
        { paymentId: 'p1', method: CASH, paymentItemId: 'i1', amount: 100000 },
        { paymentId: 'p1', method: CASH, paymentItemId: 'i2', amount: 50000.01 },
      ]),
    ).toThrow(BadRequestException);
    expect(() => validateClosureLines(day, [{ paymentId: 'p2', method: CARD, amount: 50000.01 }])).toThrow(BadRequestException);
  });

  it('zero-money contract payment accepts only 0', () => {
    expect(validateClosureLines(day, [{ paymentId: 'p3', method: CONTRACT, amount: 0 }])).toEqual([
      { paymentId: 'p3', method: CONTRACT, paymentItemId: null, amount: 0, label: PAYMENT_LINE_LABEL },
    ]);
    expect(() => validateClosureLines(day, [{ paymentId: 'p3', method: CONTRACT, amount: 1 }])).toThrow(BadRequestException);
    expect(() => validateClosureLines(day, [{ paymentId: 'p3', method: CONTRACT, amount: -1 }])).toThrow(BadRequestException);
  });

  it('zero-money payment has no service lines (service lines need a single method with net > 0)', () => {
    expect(() => validateClosureLines(day, [{ paymentId: 'p3', method: CONTRACT, paymentItemId: 'i4', amount: 0 }])).toThrow(BadRequestException);
  });

  describe('negative day net (refund today of an earlier-day payment, ruling R2)', () => {
    // paid 250 000 cash on an earlier day, 100 000 refunded in cash today → today's CASH net is −100 000
    const refundDay: DayClosePaymentLite[] = [
      { paymentId: 'r1', dayByMethod: { CASH: -100000 }, items: [{ paymentItemId: 'ri1', label: 'MRT' }] },
      // money in by card and out in cash on the same day → mixed, per method only
      { paymentId: 'r2', dayByMethod: { CARD: 80000, CASH: -20000 }, items: [{ paymentItemId: 'ri2', label: 'EKG' }] },
    ];

    it('accepts a CASH −100 000 payment line, labelled as a refund', () => {
      expect(validateClosureLines(refundDay, [{ paymentId: 'r1', method: CASH, amount: -100000 }])).toEqual([
        { paymentId: 'r1', method: CASH, paymentItemId: null, amount: -100000, label: REFUND_LINE_LABEL },
      ]);
    });

    it('accepts any part of the refund down to the net (net ≤ Σ ≤ 0)', () => {
      expect(
        validateClosureLines(refundDay, [
          { paymentId: 'r1', method: CASH, amount: -60000 },
          { paymentId: 'r2', method: CASH, amount: 0 },
          { paymentId: 'r2', method: CARD, amount: 80000 },
        ]).map((l) => [l.paymentId, l.method, l.amount, l.label]),
      ).toEqual([
        ['r1', CASH, -60000, REFUND_LINE_LABEL],
        ['r2', CASH, 0, REFUND_LINE_LABEL],
        ['r2', CARD, 80000, PAYMENT_LINE_LABEL],
      ]);
    });

    it('rejects a negative amount below the net', () => {
      expect(() => validateClosureLines(refundDay, [{ paymentId: 'r1', method: CASH, amount: -100000.01 }])).toThrow(BadRequestException);
      expect(() => validateClosureLines(refundDay, [{ paymentId: 'r2', method: CASH, amount: -20001 }])).toThrow(BadRequestException);
    });

    it('rejects a positive amount on a negative-net method', () => {
      expect(() => validateClosureLines(refundDay, [{ paymentId: 'r1', method: CASH, amount: 1 }])).toThrow(BadRequestException);
    });

    it('rejects a negative amount on a positive-net method', () => {
      expect(() => validateClosureLines(day, [{ paymentId: 'p1', method: CASH, amount: -1 }])).toThrow(BadRequestException);
      expect(() => validateClosureLines(refundDay, [{ paymentId: 'r2', method: CARD, amount: -1 }])).toThrow(BadRequestException);
    });

    it('several negative lines of one (payment, method) are summed against the net', () => {
      expect(() =>
        validateClosureLines(refundDay, [
          { paymentId: 'r1', method: CASH, amount: -60000 },
          { paymentId: 'r2', method: CASH, amount: -20000 },
        ]),
      ).not.toThrow();
    });

    it('no service lines on a negative net, nor when another method went negative', () => {
      expect(() => validateClosureLines(refundDay, [{ paymentId: 'r1', method: CASH, paymentItemId: 'ri1', amount: -100000 }])).toThrow(BadRequestException);
      expect(() => validateClosureLines(refundDay, [{ paymentId: 'r2', method: CARD, paymentItemId: 'ri2', amount: 80000 }])).toThrow(BadRequestException);
    });
  });

  it('negative or 3-decimal amount → 400', () => {
    expect(() => validateClosureLines(day, [{ paymentId: 'p1', method: CASH, amount: -1 }])).toThrow(BadRequestException);
    expect(() => validateClosureLines(day, [{ paymentId: 'p1', method: CASH, amount: 1.005 }])).toThrow(BadRequestException);
  });

  it('duplicates collapse', () => {
    const lines = validateClosureLines(day, [
      { paymentId: 'p1', method: CASH, paymentItemId: 'i1', amount: 100000 },
      { paymentId: 'p1', method: CASH, paymentItemId: 'i1', amount: 100000 },
      { paymentId: 'p2', method: CARD, amount: 50000 },
      { paymentId: 'p2', method: CARD, paymentItemId: null, amount: 50000 },
    ]);
    expect(lines.map((l) => `${l.paymentId}:${l.method}:${l.paymentItemId}`)).toEqual(['p1:CASH:i1', 'p2:CARD:null']);
  });

  it('empty → 400', () => {
    expect(() => validateClosureLines(day, [])).toThrow(BadRequestException);
  });
});

describe('computeDayByMethod', () => {
  it('cash 100 + card 50 − cash refund 30 → {CASH:70, CARD:50}', () => {
    expect(
      computeDayByMethod(
        [
          { type: PAYMENT, method: CASH, amount: 100 },
          { type: PAYMENT, method: CARD, amount: 50 },
          { type: REFUND, method: CASH, amount: 30 },
        ],
        true,
        CASH,
      ),
    ).toEqual({ CASH: 70, CARD: 50 });
  });

  it('a refund larger than the day\'s payments stays negative (signed net, ruling R2)', () => {
    // refund today of a payment made on an earlier day
    expect(computeDayByMethod([{ type: REFUND, method: CASH, amount: 100000 }], false, CASH)).toEqual({ CASH: -100000 });
    expect(
      computeDayByMethod(
        [
          { type: PAYMENT, method: CASH, amount: 50 },
          { type: REFUND, method: CASH, amount: 80 },
        ],
        true,
        CASH,
      ),
    ).toEqual({ CASH: -30 });
  });

  it('payment and refund of the same amount net to 0 (the method stays listed)', () => {
    expect(
      computeDayByMethod(
        [
          { type: PAYMENT, method: CARD, amount: 40000 },
          { type: REFUND, method: CARD, amount: 40000 },
          { type: PAYMENT, method: CASH, amount: 10000 },
        ],
        true,
        CARD,
      ),
    ).toEqual({ CARD: 0, CASH: 10000 });
  });

  it('unpaid created today → {CONTRACT:0}', () => {
    expect(computeDayByMethod([], true, CONTRACT)).toEqual({ CONTRACT: 0 });
  });

  it('keeps cents exact', () => {
    expect(
      computeDayByMethod(
        [
          { type: PAYMENT, method: TRANSFER, amount: 0.1 },
          { type: PAYMENT, method: TRANSFER, amount: 0.2 },
        ],
        false,
        CASH,
      ),
    ).toEqual({ TRANSFER: 0.3 });
  });
});
