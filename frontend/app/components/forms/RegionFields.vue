<script setup lang="ts">
/** Region and district / city selects; two grid cells, to be placed inside a form grid. */
const region = defineModel<number | undefined>('region')
const district = defineModel<number | undefined>('district')
const { t } = useI18n()
const geo = useGeoStore()
onMounted(() => void geo.load().catch(() => undefined))

const regionItems = computed(() => geo.regions.map((r) => ({ value: r.id, label: geo.label(r) })))
const unitItems = computed(() =>
  (geo.regions.find((r) => r.id === region.value)?.units ?? [])
    .filter((u) => u.isActive || u.id === district.value) // an abolished district stays only where it is already used
    .map((u) => ({ value: u.id, label: geo.label(u) })),
)

function setRegion(id: number | null | undefined) {
  if ((id ?? undefined) === region.value) return
  region.value = id ?? undefined
  district.value = undefined
}
</script>

<template>
  <UFormField :label="t('person.region')" name="regionId" class="sm:col-start-1">
    <USelectMenu
      :model-value="region"
      :items="regionItems"
      value-key="value"
      clear
      icon="i-lucide-map"
      :placeholder="t('common.select')"
      :search-input="{ placeholder: t('common.search') }"
      class="w-full"
      @update:model-value="setRegion"
    />
  </UFormField>
  <UFormField :label="t('person.district')" name="districtId">
    <USelectMenu
      :model-value="district"
      :items="unitItems"
      value-key="value"
      clear
      icon="i-lucide-map-pin"
      :disabled="!region"
      :placeholder="region ? t('common.select') : t('person.districtFirstRegion')"
      :search-input="{ placeholder: t('common.search') }"
      class="w-full"
      @update:model-value="(v: number | null | undefined) => (district = v ?? undefined)"
    />
  </UFormField>
</template>
