<script setup lang="ts">
import type { TemperatureMonth, TemperaturePoint } from '~/types/temperature'

/** A month of one device, as it is printed. */
const { t } = useI18n()
const api = useApi()
const { formatDate } = useDate()

const now = new Date()
const month = ref(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
const points = ref<TemperaturePoint[]>([])
const pointId = ref<string | undefined>()
const data = ref<TemperatureMonth | null>(null)
const pointItems = computed(() => points.value.map((p) => ({ value: p.id, label: temperaturePointName(p) })))

async function load() {
  if (pointId.value && month.value) data.value = await api.get<TemperatureMonth>(`/temperature-log/points/${pointId.value}/month`, { month: month.value })
}
onMounted(async () => {
  points.value = await api.get<TemperaturePoint[]>('/temperature-log/points')
  pointId.value = points.value.find((p) => p.isActive)?.id ?? points.value[0]?.id
})
watch([pointId, month], load)

const exporting = ref(false)
async function exportXlsx(all: boolean) {
  exporting.value = true
  try {
    await api.download(all ? '/temperature-log/export' : `/temperature-log/points/${pointId.value}/export`, { month: month.value }, `harorat-jurnali-${month.value}.xlsx`)
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <PageSection :title="t('temperature.views.month')" :description="t('temperature.monthHint')" icon="i-lucide-calendar-days">
    <template #actions>
      <USelectMenu v-model="pointId" size="sm" :items="pointItems" value-key="value" class="min-w-60" :aria-label="t('temperature.point')" />
      <UInput v-model="month" type="month" size="sm" :aria-label="t('temperature.month')" />
      <UButton size="sm" icon="i-lucide-download" :loading="exporting" :disabled="!pointId" label="Excel" @click="exportXlsx(false)" />
      <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-download" :loading="exporting" :disabled="!pointId" :label="t('temperature.exportAll')" @click="exportXlsx(true)" />
    </template>
    <EmptyState v-if="!data" icon="i-lucide-thermometer" :title="t('temperature.empty')" compact />
    <template v-else>
      <p class="mb-2 text-sm text-muted">
        {{ t('temperature.limits') }}: {{ data.limits.map((l, i) => (i ? `${formatDate(l.validFrom)}: ${l.text}` : l.text)).join('; ') || '—' }}
      </p>
      <p class="mb-3 flex flex-wrap gap-1">
        <UBadge color="neutral" variant="subtle" :label="t('temperature.totals.measured', { n: data.totals.measured, total: data.totals.expected })" />
        <UBadge v-if="data.totals.out" color="error" variant="subtle" :label="`${t('temperature.state.OUT')}: ${data.totals.out}`" />
        <UBadge v-if="data.totals.missed" color="error" variant="subtle" :label="`${t('temperature.state.MISSED')}: ${data.totals.missed}`" />
        <UBadge v-if="data.totals.min != null" color="neutral" variant="subtle" :label="`min ${data.totals.min} °C, max ${data.totals.max} °C`" />
      </p>
      <ul class="columns-1 gap-8 text-sm sm:columns-2 xl:columns-3">
        <li v-for="d in data.days" :key="d.day" class="flex break-inside-avoid items-baseline gap-3 border-b border-default py-1">
          <span class="w-24 shrink-0 tabular text-muted">{{ formatDate(d.day) }}</span>
          <span class="flex flex-wrap gap-x-4">
            <UTooltip v-for="s in d.slots" :key="s.shift" :text="[s.name, t(`temperature.state.${s.state}`), s.reading?.note, s.reading?.action].filter(Boolean).join(' · ')">
              <span class="tabular" :class="{ 'font-semibold text-error': s.state === 'OUT', 'text-xs text-error': s.state === 'MISSED', 'text-muted': s.state === 'WAITING' }">
                {{ s.reading ? (s.reading.value ?? '—') : s.state === 'MISSED' ? t('temperature.state.MISSED') : '·' }}
              </span>
            </UTooltip>
          </span>
        </li>
      </ul>
    </template>
  </PageSection>
</template>
