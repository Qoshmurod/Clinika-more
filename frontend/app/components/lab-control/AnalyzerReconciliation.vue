<script setup lang="ts">
import type { ReconciliationReport, ReconciliationRow } from '~/types/lab'

/** Per analyzer and day: counter runs vs registered tests; unregistered runs and counter jumps are highlighted. */
const { t } = useI18n()
const api = useApi()
const { isoDate, startOfMonth, formatDate } = useDate()

const range = reactive({ dateFrom: startOfMonth(), dateTo: isoDate() })
const onlyFlagged = ref(false)
const report = ref<ReconciliationReport | null>(null)
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    report.value = await api.get<ReconciliationReport>('/lab-control/analyzers/reconciliation', { ...range })
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(range, load)
const rows = computed<ReconciliationRow[]>(() => (report.value?.rows ?? []).filter((r) => !onlyFlagged.value || r.flagged || r.missingEntry))
const gapClass = (r: ReconciliationRow) => ((r.gap ?? 0) > (report.value?.tolerance ?? 0) ? 'text-error font-semibold' : (r.gap ?? 0) < 0 ? 'text-muted' : '')
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-end gap-3">
      <UFormField :label="t('labControl.from')"><UInput v-model="range.dateFrom" type="date" /></UFormField>
      <UFormField :label="t('labControl.to')"><UInput v-model="range.dateTo" type="date" /></UFormField>
      <USwitch v-model="onlyFlagged" :label="t('labControl.recon.onlyFlagged')" />
      <UButton color="neutral" variant="ghost" icon="i-lucide-refresh-cw" :loading="loading" :aria-label="t('common.refresh')" @click="load" />
    </div>
    <div v-if="report" class="grid gap-3 sm:grid-cols-4">
      <StatCard :label="t('labControl.recon.patientRuns')" :value="report.totals.patientRuns" icon="i-lucide-microscope" />
      <StatCard :label="t('labControl.recon.registered')" :value="report.totals.registered" icon="i-lucide-clipboard-check" color="success" />
      <StatCard :label="t('labControl.recon.unregistered')" :value="report.totals.unregistered + report.totals.missingBefore" icon="i-lucide-triangle-alert" :color="report.totals.unregistered + report.totals.missingBefore ? 'error' : 'neutral'" />
      <StatCard :label="t('labControl.recon.unpaid')" :value="report.totals.unpaid" icon="i-lucide-wallet" :color="report.totals.unpaid ? 'warning' : 'neutral'" />
    </div>
    <UAlert v-if="report?.totals.missingEntries" color="warning" variant="subtle" icon="i-lucide-calendar-x" :title="t('labControl.recon.missingEntries', { n: report.totals.missingEntries })" />
    <PageSection>
      <div v-if="loading && !report" class="space-y-2"><USkeleton v-for="i in 5" :key="i" class="h-8" /></div>
      <EmptyState v-else-if="!rows.length" icon="i-lucide-scale" :title="t('labControl.recon.empty')" compact />
      <div v-else class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="text-left text-xs text-muted">
            <tr>
              <th class="py-2 pr-3">{{ t('labControl.counts.day') }}</th>
              <th class="py-2 pr-3">{{ t('labControl.recon.analyzer') }}</th>
              <th class="py-2 pr-3 text-right">{{ t('labControl.recon.patientRuns') }}</th>
              <th class="py-2 pr-3 text-right">{{ t('labControl.recon.registered') }}</th>
              <th class="py-2 pr-3 text-right">{{ t('labControl.recon.gap') }}</th>
              <th class="py-2 pr-3 text-right">{{ t('labControl.recon.unpaid') }}</th>
              <th class="py-2">{{ t('common.status') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr v-for="r in rows" :key="`${r.equipmentId}-${r.day}`" :class="{ 'bg-error/5': r.flagged, 'bg-warning/5': r.missingEntry }">
              <td class="py-2 pr-3 tabular">{{ formatDate(r.day) }}</td>
              <td class="py-2 pr-3">{{ r.equipmentName }}</td>
              <td class="py-2 pr-3 text-right tabular">
                <template v-if="r.count">{{ r.patientRuns }} <span class="text-xs text-muted">({{ r.runs }} − {{ r.count.qcRuns + r.count.repeatRuns }})</span></template>
                <span v-else class="text-muted">—</span>
              </td>
              <td class="py-2 pr-3 text-right tabular">{{ r.registered }}</td>
              <td class="py-2 pr-3 text-right tabular" :class="gapClass(r)">{{ r.count ? (r.gap ?? 0) : '—' }}</td>
              <td class="py-2 pr-3 text-right tabular" :class="{ 'text-warning': r.unpaid }">{{ r.unpaid || '—' }}</td>
              <td class="py-2">
                <UBadge v-if="r.missingEntry" color="warning" variant="subtle" :label="t('labControl.recon.noEntry')" />
                <template v-else-if="r.flagged">
                  <UBadge v-if="(r.gap ?? 0) > report!.tolerance" color="error" variant="subtle" :label="t('labControl.recon.unregisteredBadge', { n: r.gap ?? 0 })" />
                  <UBadge v-if="r.missingBefore" color="error" variant="subtle" class="ml-1" :label="t('labControl.recon.jumpBadge', { n: r.missingBefore })" />
                </template>
                <UBadge v-else color="success" variant="subtle" :label="t('labControl.recon.ok')" />
                <UBadge v-if="r.count?.correctedAt" color="neutral" variant="outline" class="ml-1" :label="t('labControl.recon.corrected')" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="mt-3 text-xs text-muted">{{ t('labControl.recon.legend') }}</p>
    </PageSection>
  </div>
</template>
