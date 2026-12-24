<script setup lang="ts">
import type { AnalyzerCountView, AnalyzerView, ReconciliationRow } from '~/types/lab'

/** End-of-day analyzer counter entry, the analyzer's history and (for EQUIPMENT_MANAGE) which services it runs. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { isoDate, formatDate, formatDateTime } = useDate()
const { store, serviceOptions } = useLookupOptions()

const analyzers = ref<AnalyzerView[]>([])
const loading = ref(true)
const selectedId = ref<string | undefined>()
const selected = computed(() => analyzers.value.find((a) => a.id === selectedId.value) ?? null)
const counts = ref<AnalyzerCountView[]>([])
const canEnter = computed(() => auth.can('ANALYZER_COUNTS_ENTER'))
const canMap = computed(() => auth.can('EQUIPMENT_MANAGE'))

async function load() {
  loading.value = true
  try {
    analyzers.value = await api.get<AnalyzerView[]>('/lab-control/analyzers')
    if (!selectedId.value) selectedId.value = analyzers.value.find((a) => a.services.length)?.id ?? analyzers.value[0]?.id
  } finally {
    loading.value = false
  }
}
async function loadCounts() {
  counts.value = selectedId.value ? await api.get<AnalyzerCountView[]>(`/lab-control/analyzers/${selectedId.value}/counts`, { dateFrom: isoDate(new Date(Date.now() - 45 * 86_400_000)) }) : []
}
onMounted(load)
watch(selectedId, () => {
  void loadCounts()
  resetForm()
})

// ---- entry ----
const form = reactive({ day: '', readingStart: '', readingEnd: '', qcRuns: '0', repeatRuns: '0', note: '' })
const saving = ref(false)
const lastResult = ref<ReconciliationRow | null>(null)
function resetForm() {
  Object.assign(form, { day: isoDate(), readingStart: '', readingEnd: '', qcRuns: '0', repeatRuns: '0', note: '' })
  lastResult.value = null
}
const needsStart = computed(() => !selected.value?.lastCount)
const num = (v: string) => (String(v).trim() === '' ? undefined : Number(v))
async function save() {
  if (!selected.value) return
  saving.value = true
  try {
    lastResult.value = await api.post<ReconciliationRow>(`/lab-control/analyzers/${selected.value.id}/counts`, {
      day: form.day,
      readingStart: num(form.readingStart),
      readingEnd: num(form.readingEnd),
      qcRuns: num(form.qcRuns) ?? 0,
      repeatRuns: num(form.repeatRuns) ?? 0,
      note: form.note.trim() || null,
    })
    toast.add({ title: t('labControl.counts.saved'), color: lastResult.value.flagged ? 'warning' : 'success', icon: 'i-lucide-check' })
    form.readingStart = ''
    form.readingEnd = ''
    form.note = ''
    await Promise.all([load(), loadCounts()])
  } finally {
    saving.value = false
  }
}

// ---- correction ----
const correctOpen = ref(false)
const correcting = ref<AnalyzerCountView | null>(null)
const correction = reactive({ readingStart: '', readingEnd: '', qcRuns: '', repeatRuns: '', note: '', reason: '' })
function openCorrect(c: AnalyzerCountView) {
  correcting.value = c
  Object.assign(correction, { readingStart: String(c.readingStart), readingEnd: String(c.readingEnd), qcRuns: String(c.qcRuns), repeatRuns: String(c.repeatRuns), note: c.note ?? '', reason: '' })
  correctOpen.value = true
}
async function saveCorrection() {
  if (!correcting.value) return
  if (correction.reason.trim().length < 3) {
    toast.add({ title: t('labControl.counts.reasonRequired'), color: 'warning' })
    return
  }
  saving.value = true
  try {
    await api.patch(`/lab-control/analyzer-counts/${correcting.value.id}`, {
      readingStart: Number(correction.readingStart),
      readingEnd: Number(correction.readingEnd),
      qcRuns: Number(correction.qcRuns),
      repeatRuns: Number(correction.repeatRuns),
      note: correction.note.trim() || null,
      reason: correction.reason.trim(),
    })
    toast.add({ title: t('labControl.counts.corrected'), color: 'success', icon: 'i-lucide-check' })
    correctOpen.value = false
    await Promise.all([load(), loadCounts()])
  } finally {
    saving.value = false
  }
}

// ---- service mapping ----
const mapOpen = ref(false)
const mapping = ref<{ serviceId: string; runs: number }[]>([])
const addServiceId = ref<string | undefined>()
async function openMap() {
  await store.loadServices().catch(() => undefined)
  mapping.value = (selected.value?.services ?? []).map((s) => ({ serviceId: s.serviceId, runs: s.runs }))
  mapOpen.value = true
}
const serviceLabel = (id: string) => serviceOptions.value.find((o) => o.value === id)?.label ?? id
watch(addServiceId, (id) => {
  if (id && !mapping.value.some((m) => m.serviceId === id)) mapping.value.push({ serviceId: id, runs: 1 })
  addServiceId.value = undefined
})
async function saveMapping() {
  if (!selected.value) return
  saving.value = true
  try {
    await api.put(`/lab-control/analyzers/${selected.value.id}/services`, { items: mapping.value.map((m) => ({ serviceId: m.serviceId, runs: Number(m.runs) || 1 })) })
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    mapOpen.value = false
    await load()
  } finally {
    saving.value = false
  }
}
const analyzerItems = computed(() => analyzers.value.map((a) => ({ value: a.id, label: a.model ? `${a.name} (${a.model})` : a.name })))
const userName = (u: { firstName: string; lastName: string } | null) => (u ? `${u.lastName} ${u.firstName}` : '—')
</script>

<template>
  <div class="space-y-4">
    <div v-if="loading" class="space-y-2"><USkeleton v-for="i in 3" :key="i" class="h-12" /></div>
    <EmptyState v-else-if="!analyzers.length" icon="i-lucide-microscope" :title="t('labControl.analyzers.none')" :description="t('labControl.analyzers.noneHint')" />
    <template v-else>
      <div class="flex flex-wrap items-center gap-2">
        <USelectMenu v-model="selectedId" :items="analyzerItems" value-key="value" class="w-full sm:w-96" />
        <UButton v-if="canMap" color="neutral" variant="outline" icon="i-lucide-link" :label="t('labControl.analyzers.services')" @click="openMap" />
      </div>
      <UAlert
        v-if="selected && !selected.services.length"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="t('labControl.analyzers.noServices')"
        :description="t('labControl.analyzers.noServicesHint')"
      />
      <p v-else-if="selected" class="text-sm text-muted">
        {{ t('labControl.analyzers.runsServices') }}: {{ selected.services.map((s) => (s.runs > 1 ? `${s.name} ×${s.runs}` : s.name)).join(', ') }}
      </p>

      <div class="grid gap-4 lg:grid-cols-[minmax(0,420px)_1fr]">
        <PageSection v-if="canEnter && selected" :title="t('labControl.counts.enter')" icon="i-lucide-gauge">
          <div class="space-y-3">
            <UFormField :label="t('labControl.counts.day')" required>
              <UInput v-model="form.day" type="date" :max="isoDate()" class="w-full" />
            </UFormField>
            <div class="grid grid-cols-2 gap-3">
              <UFormField :label="t('labControl.counts.readingStart')" :required="needsStart" :hint="needsStart ? undefined : t('labControl.counts.startDefault', { n: selected.lastCount?.readingEnd ?? '' })">
                <UInput v-model="form.readingStart" type="number" min="0" class="w-full" />
              </UFormField>
              <UFormField :label="t('labControl.counts.readingEnd')" required>
                <UInput v-model="form.readingEnd" type="number" min="0" class="w-full" />
              </UFormField>
              <UFormField :label="t('labControl.counts.qcRuns')"><UInput v-model="form.qcRuns" type="number" min="0" class="w-full" /></UFormField>
              <UFormField :label="t('labControl.counts.repeatRuns')"><UInput v-model="form.repeatRuns" type="number" min="0" class="w-full" /></UFormField>
            </div>
            <UFormField :label="t('labControl.note')"><UTextarea v-model="form.note" :rows="2" :maxlength="500" class="w-full" /></UFormField>
            <UButton block icon="i-lucide-save" :loading="saving" :label="t('common.save')" :disabled="num(form.readingEnd) === undefined || (needsStart && num(form.readingStart) === undefined)" @click="save" />
            <UAlert
              v-if="lastResult"
              :color="lastResult.flagged ? 'warning' : 'success'"
              variant="subtle"
              :icon="lastResult.flagged ? 'i-lucide-triangle-alert' : 'i-lucide-circle-check'"
              :title="lastResult.flagged ? t('labControl.recon.flaggedTitle', { n: Math.max(0, lastResult.gap ?? 0) }) : t('labControl.recon.okTitle')"
              :description="t('labControl.recon.summaryLine', { runs: lastResult.patientRuns ?? 0, registered: lastResult.registered, unpaid: lastResult.unpaid })"
            />
          </div>
        </PageSection>

        <PageSection :title="t('labControl.counts.history')" icon="i-lucide-history">
          <EmptyState v-if="!counts.length" icon="i-lucide-gauge" :title="t('labControl.counts.empty')" />
          <div v-else class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="text-left text-xs text-muted">
                <tr>
                  <th class="py-2 pr-3">{{ t('labControl.counts.day') }}</th>
                  <th class="py-2 pr-3 text-right">{{ t('labControl.counts.readings') }}</th>
                  <th class="py-2 pr-3 text-right">{{ t('labControl.counts.qcRepeats') }}</th>
                  <th class="py-2 pr-3">{{ t('labControl.counts.enteredBy') }}</th>
                  <th class="py-2" />
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="c in counts" :key="c.id">
                  <td class="py-2 pr-3 tabular">{{ formatDate(c.day) }}</td>
                  <td class="py-2 pr-3 text-right tabular">{{ c.readingStart }} → {{ c.readingEnd }} <span class="text-muted">({{ c.readingEnd - c.readingStart }})</span></td>
                  <td class="py-2 pr-3 text-right tabular">{{ c.qcRuns }} / {{ c.repeatRuns }}</td>
                  <td class="py-2 pr-3">
                    <p>{{ userName(c.enteredBy) }}</p>
                    <p v-if="c.correctedAt" class="text-xs text-warning">
                      {{ t('labControl.counts.correctedBy', { name: userName(c.correctedBy), at: formatDateTime(c.correctedAt) }) }}: {{ c.correctionReason }}
                    </p>
                  </td>
                  <td class="py-2 text-right">
                    <UButton v-if="canEnter" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="t('common.edit')" @click="openCorrect(c)" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </PageSection>
      </div>
    </template>

    <UModal v-model:open="correctOpen" :title="t('labControl.counts.correctTitle')" :description="correcting ? formatDate(correcting.day) : ''">
      <template #body>
        <div class="space-y-3">
          <UAlert color="warning" variant="subtle" icon="i-lucide-bell-ring" :description="t('labControl.counts.correctHint')" />
          <div class="grid grid-cols-2 gap-3">
            <UFormField :label="t('labControl.counts.readingStart')"><UInput v-model="correction.readingStart" type="number" min="0" class="w-full" /></UFormField>
            <UFormField :label="t('labControl.counts.readingEnd')"><UInput v-model="correction.readingEnd" type="number" min="0" class="w-full" /></UFormField>
            <UFormField :label="t('labControl.counts.qcRuns')"><UInput v-model="correction.qcRuns" type="number" min="0" class="w-full" /></UFormField>
            <UFormField :label="t('labControl.counts.repeatRuns')"><UInput v-model="correction.repeatRuns" type="number" min="0" class="w-full" /></UFormField>
          </div>
          <UFormField :label="t('labControl.note')"><UTextarea v-model="correction.note" :rows="2" :maxlength="500" class="w-full" /></UFormField>
          <UFormField :label="t('labControl.counts.reason')" required><UTextarea v-model="correction.reason" :rows="2" :maxlength="500" class="w-full" /></UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="correctOpen = false" />
          <UButton icon="i-lucide-save" :loading="saving" :label="t('common.save')" @click="saveCorrection" />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="mapOpen" :title="t('labControl.analyzers.services')" :description="selected?.name">
      <template #body>
        <div class="space-y-3">
          <p class="text-sm text-muted">{{ t('labControl.analyzers.servicesHint') }}</p>
          <USelectMenu v-model="addServiceId" :items="serviceOptions" value-key="value" :placeholder="t('labControl.analyzers.addService')" class="w-full" />
          <div v-for="(m, i) in mapping" :key="m.serviceId" class="flex items-center gap-2">
            <span class="min-w-0 flex-1 truncate text-sm">{{ serviceLabel(m.serviceId) }}</span>
            <UInput v-model="m.runs" type="number" min="1" max="100" class="w-24">
              <template #trailing><span class="text-xs text-muted">×</span></template>
            </UInput>
            <UButton color="error" variant="ghost" icon="i-lucide-x" :aria-label="t('labControl.remove')" @click="mapping.splice(i, 1)" />
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="mapOpen = false" />
          <UButton icon="i-lucide-save" :loading="saving" :label="t('common.save')" @click="saveMapping" />
        </div>
      </template>
    </UModal>
  </div>
</template>
