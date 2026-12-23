export const toTiyin = (amount: number): number => Math.round(amount * 100);

const PAYME_CHECKOUT = 'https://checkout.paycom.uz';
const PAYME_TEST_CHECKOUT = 'https://test.paycom.uz';
const CLICK_CHECKOUT = 'https://my.click.uz/services/pay';

/** https://developer.help.paycom.uz/initsializatsiya-platezhey/otpravka-cheka-po-metodu-get */
export const paymeLink = (o: { merchantId: string; orderNo: string; amount: number; test: boolean }): string => {
  const params = `m=${o.merchantId};ac.order_id=${o.orderNo};a=${toTiyin(o.amount)}`;
  return `${o.test ? PAYME_TEST_CHECKOUT : PAYME_CHECKOUT}/${Buffer.from(params).toString('base64')}`;
};

/** https://docs.click.uz/en/click-button/ */
export const clickLink = (o: { merchantId: string; serviceId: string; orderNo: string; amount: number }): string => {
  const query = new URLSearchParams({ service_id: o.serviceId, merchant_id: o.merchantId, amount: o.amount.toFixed(2), transaction_param: o.orderNo });
  return `${CLICK_CHECKOUT}?${query.toString()}`;
};
