const GROUP_REGEX = /\B(?=(\d{3})+(?!\d))/g

/** Stock amount with up to 3 decimals (norms: 6) and space-grouped thousands: 1234.5 → "1 234,5". */
export function formatQty(value: number | string | null | undefined, decimals = 3): string {
  const f = 10 ** decimals
  const n = Math.round(Number(value ?? 0) * f) / f
  if (!Number.isFinite(n)) return '0'
  const [int = '0', frac] = Math.abs(n).toString().split('.')
  return (n < 0 ? '-' : '') + int.replace(GROUP_REGEX, ' ') + (frac ? `,${frac}` : '')
}
