import { createHash, timingSafeEqual } from 'crypto';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/** Constant-time comparison of secrets of any length. */
export const sameSecret = (a: string, b: string): boolean => timingSafeEqual(digest(a), digest(b));

/** Payme signs in with HTTP Basic: login `Paycom`, password = the cash desk key. */
export const isPaymeAuthorized = (header: string | undefined, key: string): boolean => {
  const encoded = /^Basic ([A-Za-z0-9+/=]+)$/.exec(header ?? '')?.[1];
  return !!key && !!encoded && sameSecret(Buffer.from(encoded, 'base64').toString('utf8'), `Paycom:${key}`);
};

export interface ClickSigned {
  click_trans_id: string;
  service_id: string;
  merchant_trans_id: string;
  /** Only in Complete. */
  merchant_prepare_id?: string;
  amount: string;
  action: string;
  sign_time: string;
}

/** Click SHOP-API signature. The fields are used exactly as received: "1000" and "1000.00" give different signatures. */
export const clickSignature = (r: ClickSigned, secretKey: string): string =>
  createHash('md5')
    .update(`${r.click_trans_id}${r.service_id}${secretKey}${r.merchant_trans_id}${r.merchant_prepare_id ?? ''}${r.amount}${r.action}${r.sign_time}`)
    .digest('hex');
