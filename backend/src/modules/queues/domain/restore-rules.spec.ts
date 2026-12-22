import { PatientContractStatus, PaymentStatus } from '../../../common/constants/enums';
import { restoreBlock } from './restore-rules';

const payment = (status: PaymentStatus, deletedAt: Date | null = null) => ({ status, deletedAt });

describe('restoreBlock', () => {
  it.each([PaymentStatus.PAID, PaymentStatus.PARTIALLY_PAID, PaymentStatus.UNPAID])('a ticket of a %s payment can come back', (status) => {
    expect(restoreBlock(payment(status), null)).toBeNull();
    expect(restoreBlock(payment(status), PatientContractStatus.ACTIVE)).toBeNull();
    expect(restoreBlock(payment(status), PatientContractStatus.COMPLETED)).toBeNull();
  });

  it.each([PaymentStatus.REFUNDED, PaymentStatus.CANCELLED])('a ticket of a %s payment stays cancelled', (status) => {
    expect(restoreBlock(payment(status), null)).toMatch(/refunded or cancelled/);
  });

  it('a ticket of a deleted payment stays cancelled', () => {
    expect(restoreBlock(payment(PaymentStatus.PAID, new Date()), null)).toMatch(/deleted/);
  });

  it('a ticket of a cancelled contract stays cancelled even when used services were paid', () => {
    expect(restoreBlock(payment(PaymentStatus.PAID), PatientContractStatus.CANCELLED)).toMatch(/contract/);
  });

  it('a ticket without a payment is not blocked', () => {
    expect(restoreBlock(null, null)).toBeNull();
  });
});
