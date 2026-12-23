type UserRef = { id: string; firstName: string; lastName: string } | null

export type TemperatureState = 'OK' | 'OUT' | 'NOT_MEASURED' | 'WAITING' | 'MISSED'
export interface TemperatureShift {
  name: string
  until: string
}
export interface TemperatureReading {
  id: string
  value: number | null
  low: number | null
  high: number | null
  isLate: boolean
  note: string | null
  action: string | null
  createdBy: UserRef
  createdAt: string
  correctedAt: string | null
  correctReason: string | null
}
export interface TemperatureSlot {
  day: string
  shift: number
  name: string
  until: string
  state: TemperatureState
  reading: TemperatureReading | null
}
export interface TemperaturePoint {
  id: string
  equipment: { id: string; name: string; inventoryNumber: string | null; location: string | null; status: string }
  name: string | null
  isActive: boolean
  schedule: { validFrom: string; low: number | null; high: number | null; shifts: TemperatureShift[]; weekdays: number[] }
}
export interface TemperatureDay {
  day: string
  today: string
  points: (TemperaturePoint & { slots: TemperatureSlot[] })[]
}
export interface TemperatureMonth {
  point: TemperaturePoint
  month: string
  limits: { validFrom: string; text: string }[]
  days: { day: string; slots: TemperatureSlot[] }[]
  totals: { expected: number; measured: number; out: number; notMeasured: number; missed: number; min: number | null; max: number | null }
}
