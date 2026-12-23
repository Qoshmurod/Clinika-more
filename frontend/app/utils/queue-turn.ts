import type { QueueTicket } from '~/types/api'

/** 0 = booked and due, 1 = walk-in, 2 = booked but came early. */
function group(tk: QueueTicket, now: number): number {
  if (!tk.appointmentAt) return 1
  return Date.parse(tk.appointmentAt) <= now ? 0 : 2
}

/** Whose turn it is among waiting tickets. The hall board uses the same order (`TURN_SQL` in the backend). */
export function queueTurn(tickets: QueueTicket[], now: number = Date.now()): QueueTicket[] {
  return [...tickets].sort(
    (a, b) =>
      group(a, now) - group(b, now) ||
      Date.parse(a.appointmentAt ?? a.createdAt) - Date.parse(b.appointmentAt ?? b.createdAt) ||
      a.sequence - b.sequence,
  )
}
