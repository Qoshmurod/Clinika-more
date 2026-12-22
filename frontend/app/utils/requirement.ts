/** "6 – 9", "≤ 45", "≥ 1", "Aniqlanmadi"; "—" without a requirement. */
export const requirementText = (r: { low: number | null; high: number | null; text: string | null }): string => {
  if (r.text) return r.text
  if (r.low !== null && r.high !== null) return `${r.low} – ${r.high}`
  if (r.high !== null) return `≤ ${r.high}`
  if (r.low !== null) return `≥ ${r.low}`
  return '—'
}
