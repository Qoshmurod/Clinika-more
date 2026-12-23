export const PLATE_ROWS = 'ABCDEFGH'
export const PLATE_COLUMNS = 12

/** Every well in the order a plate is filled: A1, B1 ... H1, A2 ... */
export const PLATE_POSITIONS: string[] = Array.from({ length: PLATE_COLUMNS }, (_, c) => [...PLATE_ROWS].map((r) => `${r}${c + 1}`)).flat()

const NO_SIGNAL = /^(-|–|—|n\/?a|no ?ct|undetermined|undet\.?|yo[‘'ʻ’`]?q)$/i

/** A typed or pasted reading. A comma is a decimal point; "-" and what PCR devices print for "no Ct" mean no signal. */
export function parseReading(text: string): { value: number | null; noSignal: boolean; wrong: boolean } {
  const raw = text.trim()
  if (!raw) return { value: null, noSignal: false, wrong: false }
  if (NO_SIGNAL.test(raw)) return { value: null, noSignal: true, wrong: false }
  const value = /^[-+]?\d+([.,]\d+)?$/.test(raw) ? Number(raw.replace(',', '.')) : Number.NaN
  return Number.isNaN(value) ? { value: null, noSignal: false, wrong: true } : { value, noSignal: false, wrong: false }
}

/**
 * Readings copied from the device: a plate table (with or without its A-H and 1-12 headings) gives a value per
 * position, a single column gives the values in order.
 */
export function parsePlateText(text: string): { byPosition: Record<string, string> } | { inOrder: string[] } {
  const lines = text.replace(/\s+$/, '').split(/\r?\n/).map((line) => line.split(/\t|;| {2,}/).map((c) => c.trim()))
  const rows = lines.filter((cells) => cells.some(Boolean))
  if (rows.every((cells) => cells.filter(Boolean).length === 1 && !/^[A-H]$/i.test(cells[0]!))) return { inOrder: rows.map((cells) => cells.find(Boolean)!) }
  const heading = rows[0]?.filter(Boolean) ?? []
  const body = heading.length > 1 && heading.every((c, i) => c === String(i + 1)) ? rows.slice(1) : rows
  const byPosition: Record<string, string> = {}
  body.forEach((cells, i) => {
    const lettered = /^[A-H]$/i.test(cells[0] ?? '')
    const row = lettered ? cells[0]!.toUpperCase() : PLATE_ROWS[i]
    if (!row) return
    ;(lettered ? cells.slice(1) : cells).slice(0, PLATE_COLUMNS).forEach((cell, c) => {
      if (cell) byPosition[`${row}${c + 1}`] = cell
    })
  })
  return { byPosition }
}

export const RUN_STATUS_COLOR = { DRAFT: 'neutral', COMPLETED: 'success', CANCELLED: 'error' } as const
export const OUTCOME_COLOR = { POSITIVE: 'error', NEGATIVE: 'success', GREY: 'warning', INVALID: 'neutral' } as const
