<script setup lang="ts">
import type { LabReportView } from '~/types/lab'

/** Structured results by status: drafts, waiting for the lab head, approved. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const { isoDate, formatDateTime } = useDate()

const status = ref<string | undefined>(auth.can('LAB_REPORTS_APPROVE') ? 'SUBMITTED' : 'DRAFT')
const range = reactive({ dateFrom: isoDate(new Date(Date.now() - 13 * 86_400_000)), dateTo: isoDate() })
const items = ref<LabReportView[]>([])
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    items.value = await api.get<LabReportView[]>('/lab-reports', { status: status.value, ...range, limit: 100 })
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch([status, range], load, { deep: true })

const editorOpen = ref(false)
const editingId = ref<string | null>(null)
function openReport(r: LabReportView) {
  editingId.value = r.id
  editorOpen.value = true
}
const statusItems = computed(() => (['DRAFT', 'SUBMITTED', 'APPROVED'] as const).map((s) => ({ value: s, label: t(`laboratory.reports.status.${s}`) })))
const statusColor = { DRAFT: 'neutral', SUBMITTED: 'warning', APPROVED: 'success' } as const
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-2">
      <FilterSelect v-model="status" :items="statusItems" icon="i-lucide-filter" />
      <UInput v-model="range.dateFrom" type="date" />
      <UInput v-model="range.dateTo" type="date" />
      <UButton color="neutral" variant="ghost" icon="i-lucide-refresh-cw" :loading="loading" :aria-label="t('common.refresh')" @click="load" />
    </div>
    <PageSection>
      <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-10" /></div>
      <EmptyState v-else-if="!items.length" icon="i-lucide-clipboard-list" :title="t('laboratory.reports.empty')" :description="t('laboratory.reports.emptyHint')" compact />
      <ul v-else class="divide-y divide-default">
        <li v-for="r in items" :key="r.id" class="flex cursor-pointer flex-wrap items-center gap-3 py-2 hover:bg-elevated/50" @click="openReport(r)">
          <div class="min-w-0 flex-1">
            <p class="truncate font-medium text-highlighted">{{ r.title }}</p>
            <p class="truncate text-xs text-muted">
              {{ personName(r.patient, true) }} · {{ r.patient.patientCode }}<template v-if="r.queueTicket"> · {{ r.queueTicket.ticketNumber }}</template> · {{ formatDateTime(r.updatedAt) }}
            </p>
          </div>
          <UBadge v-if="r.abnormalCount" color="warning" variant="subtle" :label="t('laboratory.reports.abnormal', { n: r.abnormalCount })" />
          <UBadge v-if="r.isPreliminary || (r.preliminaries.length && r.status !== 'APPROVED')" color="info" variant="subtle" :label="t(r.isPreliminary ? 'laboratory.microbiology.preliminary' : 'laboratory.microbiology.preliminaryIssued')" />
          <UBadge :color="statusColor[r.status]" variant="subtle" :label="t(`laboratory.reports.status.${r.status}`)" />
        </li>
      </ul>
    </PageSection>
    <LabReportEditor v-model:open="editorOpen" :report-id="editingId" @changed="load" />
  </div>
</template>
