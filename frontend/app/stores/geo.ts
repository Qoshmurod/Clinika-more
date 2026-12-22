import { defineStore } from 'pinia'
import type { GeoName, GeoRegion } from '~/types/api'

/** Regions, districts and cities of Uzbekistan (loaded once per session). */
export const useGeoStore = defineStore('geo', () => {
  const { $i18n } = useNuxtApp()
  const regions = ref<GeoRegion[]>([])
  let loading: Promise<void> | null = null

  function load(): Promise<void> {
    if (regions.value.length) return Promise.resolve()
    loading ??= useApi()
      .get<GeoRegion[]>('/geo/regions')
      .then((rows) => {
        regions.value = rows
      })
      .finally(() => {
        loading = null
      })
    return loading
  }

  /** Official names exist in Uzbek and Russian only; other languages show the Uzbek (Latin) one. */
  function label(x: GeoName): string {
    if ($i18n.locale.value === 'uz-cyrl') return x.nameUzCyrl
    return $i18n.locale.value === 'ru' ? x.nameRu : x.nameUz
  }

  /** "Region, district, street" with the parts that are known. */
  function fullAddress(p: { regionId?: number | null; districtId?: number | null; address?: string | null }): string | null {
    const region = regions.value.find((r) => r.id === p.regionId)
    const unit = region?.units.find((u) => u.id === p.districtId)
    return [region && label(region), unit && label(unit), p.address].filter(Boolean).join(', ') || null
  }

  return { regions, load, label, fullAddress }
})
