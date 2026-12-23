import type { TemperaturePoint, TemperatureState } from '~/types/temperature'

export const temperatureColor: Record<TemperatureState, 'success' | 'error' | 'warning' | 'neutral'> = { OK: 'success', OUT: 'error', MISSED: 'error', NOT_MEASURED: 'warning', WAITING: 'neutral' }

export const temperatureLimits = ({ low, high }: { low: number | null; high: number | null }): string => {
  if (low != null && high != null) return `${low} … ${high} °C`
  return low != null ? `≥ ${low} °C` : `≤ ${high} °C`
}

export const temperaturePointName = (p: TemperaturePoint): string => [p.equipment.name, p.name].filter(Boolean).join(', ')

/** "4,5" and "4.5" → 4.5; anything else, or more than one decimal → null */
export const parseTemperature = (text: string): number | null => (/^[-−]?\d{1,3}([.,]\d)?$/.test(text.trim()) ? Number(text.trim().replace(',', '.').replace('−', '-')) : null)
