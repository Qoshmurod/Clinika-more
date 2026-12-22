<script setup lang="ts">
import type { EChartsCoreOption } from 'echarts/core'
import type { DynamicsSeries } from '~/types/lab'

/** Approved structured values of a patient over time, one indicator at a time, with its reference band. */
const props = defineProps<{ patientId: string }>()
const { t } = useI18n()
const api = useApi()
const { formatDate } = useDate()
const theme = useChartTheme()

const series = ref<DynamicsSeries[]>([])
const selected = ref<string | undefined>()
onMounted(async () => {
  series.value = (await api.get<DynamicsSeries[]>(`/lab-reports/dynamics/${props.patientId}`, undefined, { toastError: false }).catch(() => [])).filter((s) => s.resultType === 'NUMBER' && s.points.length)
  selected.value = series.value.find((s) => s.points.length > 1)?.testId ?? series.value[0]?.testId
})
const current = computed(() => series.value.find((s) => s.testId === selected.value) ?? null)
const items = computed(() => series.value.map((s) => ({ value: s.testId, label: `${s.name} (${s.points.length})` })))
const option = computed<EChartsCoreOption>(() => {
  const s = current.value
  if (!s) return {}
  const xs = s.points.map((p) => formatDate(p.date))
  const band = (key: 'refLow' | 'refHigh') => ({ type: 'line', data: s.points.map((p) => p[key]), symbol: 'none', lineStyle: { type: 'dashed', width: 1, color: '#94a3b8' }, tooltip: { show: false } })
  return {
    tooltip: { ...theme.tooltip.value, trigger: 'axis' },
    grid: { left: 48, right: 16, top: 16, bottom: 30 },
    xAxis: { type: 'category', data: xs, axisLabel: { color: theme.base.value.muted } },
    yAxis: { type: 'value', scale: true, axisLabel: { color: theme.base.value.muted }, splitLine: { lineStyle: { color: theme.base.value.grid } } },
    series: [
      band('refLow'),
      band('refHigh'),
      {
        type: 'line',
        name: s.unit ? `${s.name}, ${s.unit}` : s.name,
        data: s.points.map((p) => ({ value: p.value, itemStyle: { color: p.flag && p.flag !== 'N' ? '#ef4444' : '#10b981' } })),
        symbolSize: 9,
        lineStyle: { color: '#6366f1' },
      },
    ],
  }
})
</script>

<template>
  <ChartCard v-if="series.length" :title="t('labResults.dynamics')" :description="t('labResults.dynamicsHint')" :option="option" height="260px">
    <template #actions>
      <USelectMenu v-model="selected" :items="items" value-key="value" size="sm" class="w-64" />
    </template>
  </ChartCard>
</template>
