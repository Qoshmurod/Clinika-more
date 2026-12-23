<script setup lang="ts">
import type { LabSampleSummary, LabSampleView, SampleStatus } from '~/types/lab'

/** Sample desk: scanner box, open samples with status buttons, today's turnaround and the rejection log. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { isoDate, formatDateTime } = useDate()

const canManage = computed(() => auth.can('SAMPLES_MANAGE'))
const status = ref<string | undefined>('RECEIVED,IN_ANALYSIS')
const range = reactive({ dateFrom: isoDate(new Date(Date.now() - 6 * 86_400_000)), dateTo: isoDate() })
const items = ref<LabSampleView[]>([])
const summary = ref<LabSampleSummary | null>(null)
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    const [list, sum] = await Promise.all([
      api.get<LabSampleView[]>('/lab-samples', { status: status.value?.split(','), dateFrom: range.dateFrom, dateTo: range.dateTo, limit: 100 }),
      api.get<LabSampleSummary>('/lab-samples/summary', { ...range }),
    ])
    items.value = list
    summary.value = sum
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch([status, range], load, { deep: true })

// ---- scanner ----
const scan = ref('')
const scanned = ref<LabSampleView | null>(null)
async function lookup() {
  const code = scan.value.trim()
  if (!code) return
  try {
    scanned.value = await api.get<LabSampleView>(`/lab-samples/barcode/${encodeURIComponent(code)}`, undefined, { toastError: true })
  } catch {
    scanned.value = null
  }
  scan.value = ''
}

async function move(s: LabSampleView, to: SampleStatus) {
  let reason: string | null = null
  if (to === 'REJECTED') {
    const r = await confirm({ title: t('laboratory.samples.rejectTitle', { code: s.barcode }), description: s.patient ? t('laboratory.samples.rejectHint') : t('laboratory.acts.rejectHint'), color: 'error', inputLabel: t('laboratory.samples.rejectReason'), inputRequired: true, inputMinLength: 2, inputMaxLength: 500, confirmLabel: t('laboratory.samples.reject') })
    if (!r.confirmed) return
    reason = r.value
  }
  const updated = await api.patch<LabSampleView>(`/lab-samples/${s.id}/status`, { status: to, reason })
  toast.add({ title: t(`laboratory.samples.status.${to}`), color: 'success', icon: 'i-lucide-check' })
  if (scanned.value?.id === s.id) scanned.value = updated
  await load()
}
const printLabels = (ids: string[]) => api.openBlob('/lab-samples/labels', { ids })

const resubmit = ref<LabSampleView | null>(null)
const resubmitOpen = ref(false)
function openResubmit(s: LabSampleView) {
  resubmit.value = s
  resubmitOpen.value = true
}

const statusItems = computed(() => [
  { value: 'RECEIVED,IN_ANALYSIS', label: t('laboratory.samples.open') },
  { value: 'RECEIVED', label: t('laboratory.samples.status.RECEIVED') },
  { value: 'IN_ANALYSIS', label: t('laboratory.samples.status.IN_ANALYSIS') },
  { value: 'READY', label: t('laboratory.samples.status.READY') },
  { value: 'REJECTED', label: t('laboratory.samples.status.REJECTED') },
])
const statusColor = { RECEIVED: 'info', IN_ANALYSIS: 'warning', READY: 'success', REJECTED: 'error' } as const
/** Who or what the sample is from: a person, or an object at an organization's site. */
const sourceOf = (s: LabSampleView) =>
  s.patient
    ? { title: personName(s.patient, true), code: s.patient.patientCode }
    : { title: [s.object?.name, s.object?.samplingPoint].filter(Boolean).join(', '), code: s.act ? `№ ${s.act.actNumber} · ${s.act.organization}` : '' }
const minutes = (m: number | null) => (m === null ? '—' : m < 60 ? t('laboratory.minutes', { n: m }) : t('laboratory.hours', { h: Math.floor(m / 60), m: m % 60 }))
</script>

<template>
  <div class="space-y-4">
    <div class="grid gap-3 sm:grid-cols-4">
      <StatCard :label="t('laboratory.samples.openNow')" :value="summary?.open.count ?? '—'" icon="i-lucide-test-tube" :hint="summary?.open.oldestReceivedAt ? t('laboratory.samples.oldest', { at: formatDateTime(summary.open.oldestReceivedAt) }) : undefined" :loading="!summary" />
      <StatCard :label="t('laboratory.samples.received')" :value="summary?.received ?? '—'" icon="i-lucide-inbox" :loading="!summary" />
      <StatCard :label="t('laboratory.samples.avgTurnaround')" :value="minutes(summary?.turnaround.avgMinutes ?? null)" icon="i-lucide-timer" color="info" :loading="!summary" />
      <StatCard :label="t('laboratory.samples.rejected')" :value="summary?.byStatus.REJECTED ?? '—'" icon="i-lucide-ban" :color="summary?.byStatus.REJECTED ? 'error' : 'neutral'" :loading="!summary" />
    </div>

    <PageSection :title="t('laboratory.samples.scan')" icon="i-lucide-scan-barcode">
      <form class="flex gap-2" @submit.prevent="lookup">
        <UInput v-model="scan" icon="i-lucide-scan-barcode" :placeholder="t('laboratory.samples.scanPlaceholder')" class="flex-1" autofocus />
        <UButton type="submit" :label="t('laboratory.samples.find')" />
      </form>
      <div v-if="scanned" class="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-default p-3">
        <div>
          <p class="font-mono text-lg font-bold">{{ scanned.barcode }} <UBadge :color="statusColor[scanned.status]" variant="subtle" :label="t(`laboratory.samples.status.${scanned.status}`)" /></p>
          <p class="text-sm">{{ sourceOf(scanned).title }} · {{ sourceOf(scanned).code }} · {{ scanned.sampleType }}</p>
          <p v-if="scanned.disposal" class="text-sm text-muted">{{ t('laboratory.samples.disposed', { n: scanned.disposal.number }) }}, {{ formatDateTime(scanned.disposal.disposedAt) }}</p>
          <p v-if="scanned.rejectReason" class="text-sm text-error">{{ scanned.rejectReason }}</p>
        </div>
        <div v-if="canManage" class="flex gap-1">
          <UButton v-if="scanned.status === 'RECEIVED'" icon="i-lucide-play" :label="t('laboratory.samples.start')" @click="move(scanned, 'IN_ANALYSIS')" />
          <UButton v-if="scanned.status === 'IN_ANALYSIS'" color="success" icon="i-lucide-check" :label="t('laboratory.samples.ready')" @click="move(scanned, 'READY')" />
          <UButton v-if="scanned.status !== 'READY' && scanned.status !== 'REJECTED'" color="error" variant="outline" icon="i-lucide-ban" :label="t('laboratory.samples.reject')" @click="move(scanned, 'REJECTED')" />
        </div>
      </div>
    </PageSection>

    <PageSection :title="t('laboratory.samples.list')" icon="i-lucide-test-tubes">
      <template #actions>
        <FilterSelect v-model="status" :items="statusItems" icon="i-lucide-filter" />
        <UInput v-model="range.dateFrom" type="date" size="sm" />
        <UInput v-model="range.dateTo" type="date" size="sm" />
      </template>
      <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-10" /></div>
      <EmptyState v-else-if="!items.length" icon="i-lucide-test-tube" :title="t('laboratory.samples.empty')" compact />
      <ul v-else class="divide-y divide-default">
        <li v-for="s in items" :key="s.id" class="flex flex-wrap items-center gap-3 py-2">
          <span class="w-36 shrink-0 font-mono font-semibold">{{ s.barcode }}</span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium">{{ sourceOf(s).title }} <span class="text-xs text-muted">{{ sourceOf(s).code }}</span></p>
            <p class="truncate text-xs text-muted">
              {{ s.sampleType }}<template v-if="s.queueTicket"> · {{ s.queueTicket.ticketNumber }}</template> · {{ formatDateTime(s.receivedAt) }}
              <template v-if="s.turnaroundMinutes !== null"> · {{ minutes(s.turnaroundMinutes) }}</template>
            </p>
            <p v-if="s.disposal" class="text-xs text-muted">{{ t('laboratory.samples.disposed', { n: s.disposal.number }) }}, {{ formatDateTime(s.disposal.disposedAt) }}</p>
            <p v-if="s.rejectReason" class="text-xs text-error">{{ s.rejectReason }}<template v-if="s.rejectionNotifiedAt"> · {{ t('laboratory.samples.notified') }}</template></p>
          </div>
          <UBadge :color="statusColor[s.status]" variant="subtle" :label="t(`laboratory.samples.status.${s.status}`)" />
          <div class="flex gap-1">
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-printer" :aria-label="t('laboratory.samples.print')" @click="printLabels([s.id])" />
            <template v-if="canManage">
              <UButton v-if="s.status === 'RECEIVED'" size="xs" variant="soft" icon="i-lucide-play" :label="t('laboratory.samples.start')" @click="move(s, 'IN_ANALYSIS')" />
              <UButton v-if="s.status === 'IN_ANALYSIS'" size="xs" color="success" variant="soft" icon="i-lucide-check" :label="t('laboratory.samples.ready')" @click="move(s, 'READY')" />
              <UButton v-if="s.status === 'RECEIVED' || s.status === 'IN_ANALYSIS'" size="xs" color="error" variant="ghost" icon="i-lucide-ban" :aria-label="t('laboratory.samples.reject')" @click="move(s, 'REJECTED')" />
              <UButton v-if="s.status === 'REJECTED' && s.patient" size="xs" variant="soft" icon="i-lucide-rotate-ccw" :label="t('laboratory.samples.resubmit')" @click="openResubmit(s)" />
            </template>
          </div>
        </li>
      </ul>
    </PageSection>

    <PageSection v-if="summary?.rejections.length" :title="t('laboratory.samples.rejectionLog')" icon="i-lucide-ban">
      <ul class="divide-y divide-default">
        <li v-for="r in summary.rejections" :key="r.reason" class="flex justify-between py-1.5 text-sm">
          <span>{{ r.reason }}</span><span class="tabular font-semibold">{{ r.count }}</span>
        </li>
      </ul>
    </PageSection>

    <SampleCreateModal
      v-if="resubmit?.patient"
      v-model:open="resubmitOpen"
      :patient-id="resubmit.patient.id"
      :patient-name="personName(resubmit.patient, true)"
      :ticket-id="resubmit.queueTicket?.id"
      :ticket-number="resubmit.queueTicket?.ticketNumber"
      :replaces-sample-id="resubmit.id"
      @created="load"
    />
  </div>
</template>
