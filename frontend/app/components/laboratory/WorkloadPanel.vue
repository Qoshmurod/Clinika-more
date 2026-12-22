<script setup lang="ts">
import type { WorkloadRow } from '~/types/lab'

/** Staff workload: what each lab person did in the period and their average turnaround. */
const { t } = useI18n()
const api = useApi()
const { isoDate, startOfMonth } = useDate()
const range = reactive({ dateFrom: startOfMonth(), dateTo: isoDate() })
const rows = ref<WorkloadRow[]>([])
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    rows.value = (await api.get<{ rows: WorkloadRow[] }>('/lab-reports/workload', { ...range })).rows
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(range, load, { deep: true })
const minutes = (m: number | null) => (m === null ? '—' : m < 60 ? t('laboratory.minutes', { n: m }) : t('laboratory.hours', { h: Math.floor(m / 60), m: m % 60 }))
</script>

<template>
  <PageSection :title="t('laboratory.workload.title')" :description="t('laboratory.workload.hint')" icon="i-lucide-users">
    <template #actions>
      <UInput v-model="range.dateFrom" type="date" size="sm" />
      <UInput v-model="range.dateTo" type="date" size="sm" />
    </template>
    <div v-if="loading && !rows.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-8" /></div>
    <EmptyState v-else-if="!rows.length" icon="i-lucide-users" :title="t('laboratory.workload.empty')" compact />
    <div v-else class="overflow-x-auto">
      <table class="w-full text-sm">
        <thead class="text-left text-xs text-muted">
          <tr>
            <th class="py-2 pr-3">{{ t('laboratory.workload.person') }}</th>
            <th class="py-2 pr-3 text-right">{{ t('laboratory.workload.samples') }}</th>
            <th class="py-2 pr-3 text-right">{{ t('laboratory.workload.tests') }}</th>
            <th class="py-2 pr-3 text-right">{{ t('laboratory.workload.uploads') }}</th>
            <th class="py-2 pr-3 text-right">{{ t('laboratory.workload.approved') }}</th>
            <th class="py-2 pr-3 text-right">{{ t('laboratory.workload.perDay') }}</th>
            <th class="py-2 text-right">{{ t('laboratory.workload.turnaround') }}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-default">
          <tr v-for="r in rows" :key="r.user.id">
            <td class="py-2 pr-3 font-medium">{{ r.user.lastName }} {{ r.user.firstName }} <span class="text-xs text-muted">{{ t('laboratory.workload.days', { n: r.activeDays }) }}</span></td>
            <td class="py-2 pr-3 text-right tabular">{{ r.samplesReceived }} / {{ r.samplesReady }}</td>
            <td class="py-2 pr-3 text-right tabular">{{ r.testsEntered }}</td>
            <td class="py-2 pr-3 text-right tabular">{{ r.resultsUploaded }}</td>
            <td class="py-2 pr-3 text-right tabular">{{ r.reportsApproved }}</td>
            <td class="py-2 pr-3 text-right tabular font-semibold">{{ r.testsPerDay ?? '—' }}</td>
            <td class="py-2 text-right tabular">{{ minutes(r.avgTurnaroundMinutes) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </PageSection>
</template>
