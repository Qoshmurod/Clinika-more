<script setup lang="ts">
import type { TemperatureDay, TemperatureSlot } from '~/types/temperature'

/** Every device with the readings expected on a day. An earlier day can be filled in; it is marked as late. */
const emit = defineEmits<{ setup: [] }>()
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()

const data = ref<TemperatureDay | null>(null)
const day = ref('')
const loading = ref(false)
const canEnter = computed(() => auth.can('TEMPERATURE_ENTER'))

let request = 0
async function load() {
  const current = ++request
  loading.value = true
  try {
    const next = await api.get<TemperatureDay>('/temperature-log', { day: day.value || undefined })
    if (current !== request) return
    data.value = next
    day.value = next.day
  } finally {
    if (current === request) loading.value = false
  }
}
onMounted(load)
watch(day, (v) => {
  if (v && v !== data.value?.day) void load()
})
// a time passes while the page is open
useIntervalFn(() => void load(), 5 * 60_000)

function changed(pointId: string, slot: TemperatureSlot) {
  const slots = data.value?.points.find((p) => p.id === pointId)?.slots
  const i = slots?.findIndex((s) => s.shift === slot.shift) ?? -1
  if (slots && i >= 0) slots[i] = slot
}
</script>

<template>
  <PageSection :title="t('temperature.views.day')" :description="t('temperature.dayHint')" icon="i-lucide-thermometer">
    <template #actions>
      <UInput v-model="day" type="date" size="sm" :max="data?.today" :aria-label="t('common.date')" />
    </template>
    <div v-if="loading && !data" class="space-y-2"><USkeleton v-for="i in 3" :key="i" class="h-16" /></div>
    <EmptyState v-else-if="!data?.points.length" icon="i-lucide-thermometer" :title="t('temperature.empty')" :description="t('temperature.emptyHint')" compact>
      <UButton v-if="auth.can('EQUIPMENT_MANAGE')" icon="i-lucide-plus" :label="t('temperature.addPoint')" @click="emit('setup')" />
    </EmptyState>
    <ul v-else class="divide-y divide-default">
      <li v-for="p in data.points" :key="p.id" class="grid gap-x-4 py-3 lg:grid-cols-[16rem_1fr]">
        <div>
          <p class="text-sm font-medium text-highlighted">{{ temperaturePointName(p) }}</p>
          <p class="text-xs text-muted">{{ [temperatureLimits(p.schedule), p.equipment.location, p.equipment.inventoryNumber && `inv. ${p.equipment.inventoryNumber}`].filter(Boolean).join(' · ') }}</p>
        </div>
        <div class="divide-y divide-default">
          <p v-if="!p.slots.length" class="py-2 text-sm text-muted">{{ t('temperature.dayOff') }}</p>
          <TemperatureSlotRow v-for="s in p.slots" :key="`${s.day}-${s.shift}`" :slot-view="s" :point="p" :can-enter="canEnter" @changed="changed(p.id, $event)" />
        </div>
      </li>
    </ul>
  </PageSection>
</template>
