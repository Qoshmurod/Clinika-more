<script setup lang="ts">
import type { DaySlots } from '~/types/appointments'

/** Free times of a doctor on one day. `v-model` = start of the chosen slot. */
const props = defineProps<{ doctorId?: string; date: string; serviceId?: string; exceptId?: string }>()
const model = defineModel<string | undefined>()
const { t } = useI18n()
const api = useApi()

const day = ref<DaySlots | null>(null)
const loading = ref(false)
let request = 0

async function load() {
  const mine = ++request
  day.value = null
  if (!props.doctorId || !/^\d{4}-\d{2}-\d{2}$/.test(props.date)) {
    model.value = undefined
    return
  }
  loading.value = true
  try {
    const res = await api.get<DaySlots>('/appointments/slots', { doctorId: props.doctorId, date: props.date, serviceId: props.serviceId, exceptId: props.exceptId }, { toastError: true })
    if (mine !== request) return
    day.value = res
    if (!res.slots.some((s) => s.startsAt === model.value)) model.value = undefined
  } catch {
    if (mine === request) model.value = undefined
  } finally {
    if (mine === request) loading.value = false
  }
}
watch(() => [props.doctorId, props.date, props.serviceId, props.exceptId], load, { immediate: true })
defineExpose({ reload: load })
</script>

<template>
  <div>
    <USkeleton v-if="loading" class="h-20" />
    <p v-else-if="!day" class="text-sm text-muted">{{ t('appointments.chooseDoctorFirst') }}</p>
    <p v-else-if="!day.hours" class="text-sm text-warning">{{ t('appointments.dayOff') }}</p>
    <p v-else-if="!day.slots.length" class="text-sm text-warning">{{ t('appointments.noSlots') }}</p>
    <template v-else>
      <p class="mb-2 text-xs text-muted">{{ t('appointments.slotHint', { from: day.hours.start, to: day.hours.end, n: day.lengthMinutes }) }}</p>
      <div class="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto" role="group" :aria-label="t('appointments.time')">
        <UButton
          v-for="s in day.slots"
          :key="s.startsAt"
          size="sm"
          class="tabular"
          :color="model === s.startsAt ? 'primary' : 'neutral'"
          :variant="model === s.startsAt ? 'solid' : 'outline'"
          :aria-pressed="model === s.startsAt"
          :label="s.time"
          @click="model = s.startsAt"
        />
      </div>
    </template>
  </div>
</template>
