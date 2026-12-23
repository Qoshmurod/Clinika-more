import type { PreviousValue } from '~/types/lab'

export interface Delta {
  /** Signed difference, null for an answer in words. */
  change: number | null
  percent: number | null
  /** The difference is above the limit the laboratory set. */
  isLarge: boolean
}

/** Compares what is typed now with the patient's previous value; null when there is nothing to compare. */
export function deltaOf(typed: string, previous: PreviousValue | null | undefined): Delta | null {
  const raw = typed.trim()
  if (!raw || !previous) return null
  if (previous.valueNumeric === null) {
    const same = raw.toLocaleLowerCase() === (previous.valueText ?? '').trim().toLocaleLowerCase()
    return same ? null : { change: null, percent: null, isLarge: !!previous.limits?.answer }
  }
  const value = Number(raw.replace(/\s/g, '').replace(',', '.'))
  if (!Number.isFinite(value)) return null
  const change = Number((value - previous.valueNumeric).toFixed(4))
  const percent = previous.valueNumeric === 0 ? null : (change / Math.abs(previous.valueNumeric)) * 100
  const { percent: maxPercent = null, absolute = null } = previous.limits ?? {}
  const isLarge = (maxPercent !== null && percent !== null && Math.abs(percent) > maxPercent) || (absolute !== null && Math.abs(change) > absolute)
  return { change, percent, isLarge }
}
