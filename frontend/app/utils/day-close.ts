import type { DayClosePayment, DayCloseLine, PaymentMethod } from '~/types/api'

/** Selection key of a day-close line: a payment's money of one method, or one of its services. */
export const lineKey = (paymentId: string, method: PaymentMethod, paymentItemId: string | null = null): string =>
  `${paymentId}|${method}|${paymentItemId ?? ''}`

export const parseLineKey = (key: string): Omit<DayCloseLine, 'amount'> => {
  const [paymentId = '', method = '', item = ''] = key.split('|')
  return { paymentId, method: method as PaymentMethod, paymentItemId: item || null }
}

/** Movement methods with money (or a 0 placeholder) on the day, in a stable order. */
export const methodsOf = (p: DayClosePayment): PaymentMethod[] =>
  (['CASH', 'CARD', 'TRANSFER', 'CONTRACT'] as const).filter((m) => p.dayByMethod[m] !== undefined)

/** Methods with money in or out on the day (signed net ≠ 0) — a refund that nets a method to 0 does not count. */
const moneyMethodsOf = (p: DayClosePayment): PaymentMethod[] => methodsOf(p).filter((m) => (p.dayByMethod[m] ?? 0) !== 0)

/** Money came in, or went out, in more than one method on the day. */
export const isMixed = (p: DayClosePayment): boolean => moneyMethodsOf(p).length > 1

/**
 * Services may be confirmed one by one only when the day's money is a single method with net > 0 (ruling R2, as the
 * backend): a mixed, refund-only (net < 0) or moneyless (net = 0) payment is confirmed per method.
 */
export const allowsItemLines = (p: DayClosePayment): boolean => {
  const money = moneyMethodsOf(p)
  return money.length === 1 && (p.dayByMethod[money[0]!] ?? 0) > 0
}

/** The method service lines are confirmed in (only when `allowsItemLines`). */
export const itemMethodOf = (p: DayClosePayment): PaymentMethod | undefined => (allowsItemLines(p) ? moneyMethodsOf(p)[0] : undefined)

/**
 * The range a (payment, method) total may take, from its signed day net (ruling R2, as the backend): 0…net when the net
 * is positive, net…0 when it is negative (a refund paid out today for an earlier payment), only 0 when it is 0.
 */
export const amountBounds = (net: number): { min: number; max: number } => (net < 0 ? { min: net, max: 0 } : { min: 0, max: net })

export const withinDayNet = (amount: number, net: number): boolean => {
  const { min, max } = amountBounds(net)
  return amount >= min && amount <= max
}

export const roundMoney = (v: number): number => Math.round(v * 100) / 100
