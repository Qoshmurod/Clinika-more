import type { HygieneParticipantInput } from '~/types/hygiene'

const isoDay = (text: string): string | null => {
  const dots = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(text)
  const iso = dots ? `${dots[3]}-${dots[2]!.padStart(2, '0')}-${dots[1]!.padStart(2, '0')}` : text
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null
  const date = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null
}

export const emptyParticipant = (): HygieneParticipantInput => ({ fullName: '', birthDate: null, job: null, attended: true, correct: null, total: null, passed: null })

/** People pasted from a spreadsheet or typed one per line: name, then a birth date and a job in any order. A leading row number is ignored. */
export function parseParticipantList(text: string): HygieneParticipantInput[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.split(/[\t;]/).map((c) => c.trim()).filter(Boolean))
    .map((cells) => (cells.length > 1 && /^\d+\.?$/.test(cells[0]!) ? cells.slice(1) : cells))
    .filter((cells) => cells.length)
    .map(([name, ...rest]) => ({
      ...emptyParticipant(),
      fullName: name!.slice(0, 200),
      birthDate: rest.map(isoDay).find(Boolean) ?? null,
      job: rest.filter((c) => !isoDay(c)).join(', ').slice(0, 150) || null,
    }))
}
