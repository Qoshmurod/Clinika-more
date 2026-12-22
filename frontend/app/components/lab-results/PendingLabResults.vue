<script setup lang="ts">
import type { PendingResultTicket, PendingResults } from '~/types/api'
import { ApiError } from '~/utils/api-error'

/**
 * Doctor cabinet: the doctor's own visits of the last 7 days in a result-issuing department (laboratory, ultrasound…)
 * that have no result file yet. Hidden for doctors of other departments.
 */
const { t } = useI18n()
const api = useApi()
const { formatDate, formatTime } = useDate()

const data = ref<PendingResults | null>(null)
const loading = ref(true)
const error = ref<ApiError | null>(null)
const selected = ref<PendingResultTicket | null>(null)
const uploadOpen = ref(false)

async function load(silent = false) {
  if (!silent) loading.value = true
  try {
    data.value = await api.get<PendingResults>('/lab-results/pending', undefined, { toastError: false })
    error.value = null
  } catch (e) {
    if (!silent) error.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
  } finally {
    loading.value = false
  }
}
onMounted(() => load())
// The cabinet reloads this with its queue; doctors outside result-issuing departments are not asked again.
defineExpose({ reload: () => (data.value?.enabled === false ? Promise.resolve() : load(true)) })

function openUpload(item: PendingResultTicket) {
  selected.value = item
  uploadOpen.value = true
}

// samples and structured results (lab staff with the permissions)
const auth = useAuthStore()
const canSamples = computed(() => auth.can('SAMPLES_MANAGE'))
const canReports = computed(() => auth.can('LAB_REPORTS_ENTER'))
const sampleOpen = ref(false)
function openSample(item: PendingResultTicket) {
  selected.value = item
  sampleOpen.value = true
}
const reportOpen = ref(false)
const reportId = ref<string | null>(null)
const creating = ref<string | null>(null)
async function enterResult(item: PendingResultTicket) {
  creating.value = item.ticketId
  try {
    const r = await api.post<{ id: string }>('/lab-reports', { patientId: item.patient.id, queueTicketId: item.ticketId })
    reportId.value = r.id
    reportOpen.value = true
  } finally {
    creating.value = null
  }
}
</script>

<template>
  <PageSection v-if="error || loading || data?.enabled" :title="t('labResults.pending')" :description="t('labResults.pendingHint')" icon="i-lucide-flask-conical">
    <template #actions>
      <UBadge v-if="data?.items.length" color="warning" variant="soft">{{ data.items.length }}</UBadge>
      <UButton color="neutral" variant="ghost" icon="i-lucide-refresh-cw" :aria-label="t('common.refresh')" @click="load()" />
    </template>
    <ErrorState v-if="error" :error="error" @retry="load()" />
    <div v-else-if="loading" class="space-y-2">
      <USkeleton v-for="i in 3" :key="i" class="h-14" />
    </div>
    <EmptyState v-else-if="!data?.items.length" :title="t('labResults.pendingEmpty')" icon="i-lucide-check-check" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="item in data.items" :key="item.ticketId" class="flex items-center gap-4 py-3">
        <span class="w-16 shrink-0 font-mono text-xl font-bold text-highlighted">{{ item.ticketNumber }}</span>
        <div class="min-w-0 flex-1">
          <p class="truncate font-medium text-highlighted">
            {{ personName(item.patient, true) }} <span class="font-mono text-xs text-muted">{{ item.patient.patientCode }}</span>
          </p>
          <p class="truncate text-xs text-muted">
            {{ item.services.join(', ') }} · {{ formatDate(item.queueDate) }}
            <template v-if="item.completedAt ?? item.startedAt"> {{ formatTime(item.completedAt ?? item.startedAt) }}</template>
          </p>
        </div>
        <StatusBadge kind="queue" :value="item.status" class="hidden sm:inline-flex" />
        <div class="flex flex-wrap justify-end gap-1">
          <UButton v-if="canSamples" color="neutral" variant="outline" icon="i-lucide-test-tube" :label="t('laboratory.samples.take')" @click="openSample(item)" />
          <UButton v-if="canReports" color="neutral" variant="outline" icon="i-lucide-keyboard" :loading="creating === item.ticketId" :label="t('laboratory.reports.enter')" @click="enterResult(item)" />
          <UButton icon="i-lucide-upload" :label="t('labResults.upload')" @click="openUpload(item)" />
        </div>
      </li>
    </ul>
    <LabResultUploadModal
      v-if="selected"
      v-model:open="uploadOpen"
      :patient-id="selected.patient.id"
      :patient-name="personName(selected.patient, true)"
      :ticket="{ id: selected.ticketId, ticketNumber: selected.ticketNumber, services: selected.services }"
      @uploaded="load(true)"
    />
    <SampleCreateModal
      v-if="selected"
      v-model:open="sampleOpen"
      :patient-id="selected.patient.id"
      :patient-name="personName(selected.patient, true)"
      :ticket-id="selected.ticketId"
      :ticket-number="selected.ticketNumber"
    />
    <LabReportEditor v-model:open="reportOpen" :report-id="reportId" @changed="load(true)" />
  </PageSection>
</template>
