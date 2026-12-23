<script setup lang="ts">
import type { TemperaturePoint, TemperatureSlot } from '~/types/temperature'

/** Missed, unmeasured and out-of-range readings of a month. */
type Problem = TemperatureSlot & { point: TemperaturePoint }
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()

const now = new Date()
const month = ref(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
const state = ref('ALL')
const items = ref<Problem[]>([])
const loading = ref(true)
const states = computed(() => [{ value: 'ALL', label: t('common.all') }, ...(['OUT', 'MISSED', 'NOT_MEASURED'] as const).map((value) => ({ value, label: t(`temperature.state.${value}`) }))])
const shown = computed(() => items.value.filter((x) => state.value === 'ALL' || x.state === state.value))

async function load() {
  if (!month.value) return
  loading.value = true
  try {
    items.value = await api.get<Problem[]>('/temperature-log/problems', { month: month.value })
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(month, load)
function changed(old: Problem, slot: TemperatureSlot) {
  Object.assign(old, slot)
}
</script>

<template>
  <PageSection :title="t('temperature.views.problems')" :description="t('temperature.problemsHint')" icon="i-lucide-triangle-alert">
    <template #actions>
      <UInput v-model="month" type="month" size="sm" :aria-label="t('temperature.month')" />
      <USelect v-model="state" size="sm" :items="states" icon="i-lucide-filter" class="min-w-44" />
    </template>
    <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 3" :key="i" class="h-10" /></div>
    <EmptyState v-else-if="!shown.length" icon="i-lucide-check" :title="t('temperature.noProblems')" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="x in shown" :key="`${x.point.id}-${x.day}-${x.shift}`" class="grid gap-x-4 py-1 lg:grid-cols-[16rem_1fr]">
        <p class="pt-2 text-sm font-medium">{{ temperaturePointName(x.point) }}</p>
        <TemperatureSlotRow :slot-view="x" :point="x.point" :can-enter="auth.can('TEMPERATURE_ENTER')" show-day @changed="changed(x, $event)" />
      </li>
    </ul>
  </PageSection>
</template>
