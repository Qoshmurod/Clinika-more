<script setup lang="ts">
import type { Appointment } from '~/types/appointments'

/** The doctor's own bookings for today that have not checked in yet. Hidden when there are none. */
const { t } = useI18n()
const api = useApi()
const { formatTime, isoDate } = useDate()
const rows = ref<Appointment[]>([])

async function reload() {
  const today = isoDate()
  try {
    rows.value = (await api.list<Appointment>('/appointments', { dateFrom: today, dateTo: today, status: ['BOOKED'], limit: 100 })).data
  } catch {
    rows.value = []
  }
}
onMounted(reload)
defineExpose({ reload })
</script>

<template>
  <PageSection v-if="rows.length" :title="t('appointments.today')" :description="t('appointments.todayHint')" icon="i-lucide-calendar-clock">
    <ul class="divide-y divide-default">
      <li v-for="a in rows" :key="a.id" class="flex items-center gap-4 py-2.5">
        <span class="tabular w-14 shrink-0 font-mono text-lg font-bold text-highlighted">{{ formatTime(a.startsAt) }}</span>
        <span class="min-w-0 flex-1">
          <span class="block truncate font-medium">{{ a.contactName }}</span>
          <span class="block truncate text-xs text-muted">{{ [a.service?.name, a.note].filter(Boolean).join(' · ') }}</span>
        </span>
        <UBadge v-if="a.confirmedAt" color="success" variant="subtle" size="sm">{{ t('appointments.confirmed') }}</UBadge>
      </li>
    </ul>
  </PageSection>
</template>
