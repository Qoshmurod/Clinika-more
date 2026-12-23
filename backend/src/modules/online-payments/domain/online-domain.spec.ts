import { createHash } from 'crypto';
import { PaymentMethod, PaymentStatus } from '../../../common/constants/enums';
import { clickLink, paymeLink, toTiyin } from './pay-links';
import { notPayable } from './payable';
import { clickSignature, isPaymeAuthorized } from './provider-auth';

const basic = (value: string) => `Basic ${Buffer.from(value).toString('base64')}`;

describe('Payme authorization', () => {
  it('accepts only the login Paycom with the exact key', () => {
    expect(isPaymeAuthorized(basic('Paycom:secret'), 'secret')).toBe(true);
    expect(isPaymeAuthorized(basic('Paycom:secre'), 'secret')).toBe(false);
    expect(isPaymeAuthorized(basic('other:secret'), 'secret')).toBe(false);
    expect(isPaymeAuthorized(undefined, 'secret')).toBe(false);
    expect(isPaymeAuthorized('Bearer x', 'secret')).toBe(false);
  });

  it('never accepts an empty key', () => {
    expect(isPaymeAuthorized(basic('Paycom:'), '')).toBe(false);
  });
});

describe('Click signature', () => {
  const request = { click_trans_id: '11', service_id: '22', merchant_trans_id: '1234567890', amount: '1000.00', action: '0', sign_time: '2026-12-22 10:00:00' };
  const md5 = (s: string) => createHash('md5').update(s).digest('hex');

  it('joins the fields in the documented order', () => {
    expect(clickSignature(request, 'KEY')).toBe(md5('1122KEY12345678901000.0002026-12-22 10:00:00'));
  });

  it('puts merchant_prepare_id before the amount in Complete', () => {
    expect(clickSignature({ ...request, action: '1', merchant_prepare_id: '7' }, 'KEY')).toBe(md5('1122KEY123456789071000.0012026-12-22 10:00:00'));
  });
});

describe('payment links', () => {
  it('builds the Payme checkout link of the documentation example', () => {
    // developer.help.paycom.uz: m=587f72c72cac0d162c722ae2;ac.order_id=197;a=500
    expect(paymeLink({ merchantId: '587f72c72cac0d162c722ae2', orderNo: '197', amount: 5, test: false })).toBe(
      'https://checkout.paycom.uz/bT01ODdmNzJjNzJjYWMwZDE2MmM3MjJhZTI7YWMub3JkZXJfaWQ9MTk3O2E9NTAw',
    );
    expect(paymeLink({ merchantId: 'm', orderNo: '1', amount: 1, test: true })).toMatch(/^https:\/\/test\.paycom\.uz\//);
  });

  it('builds the Click link with the amount as N.NN', () => {
    expect(clickLink({ merchantId: '1', serviceId: '2', orderNo: '3', amount: 1500 })).toBe('https://my.click.uz/services/pay?service_id=2&merchant_id=1&amount=1500.00&transaction_param=3');
  });

  it('converts to tiyin without float drift', () => {
    expect(toTiyin(1234.56)).toBe(123456);
    expect(toTiyin(0.29)).toBe(29);
  });
});

describe('notPayable', () => {
  const open = { deletedAt: null, status: PaymentStatus.UNPAID, method: PaymentMethod.CASH, patientContractId: null, remainingAmount: 100 };

  it('lets a patient pay what is left', () => {
    expect(notPayable(open)).toBeNull();
    expect(notPayable({ ...open, status: PaymentStatus.PARTIALLY_PAID })).toBeNull();
  });

  it('explains why not', () => {
    expect(notPayable({ ...open, deletedAt: new Date() })).toBe('CLOSED');
    expect(notPayable({ ...open, status: PaymentStatus.CANCELLED, remainingAmount: 0 })).toBe('CLOSED');
    expect(notPayable({ ...open, method: PaymentMethod.CONTRACT })).toBe('CONTRACT');
    expect(notPayable({ ...open, patientContractId: 'x' })).toBe('CONTRACT');
    expect(notPayable({ ...open, status: PaymentStatus.PAID, remainingAmount: 0 })).toBe('PAID');
  });
});
