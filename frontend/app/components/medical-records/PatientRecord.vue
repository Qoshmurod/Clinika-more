<script setup lang="ts">
import type { RecordEntry } from '~/types/medical-records'

/** The patient's visits with their notes, newest first. Loading it is written to the audit journal. */
const props = defineProps<{ patientId: string }>()
const { t, locale } = useI18n()
const api = useApi()
const toast = useToast()
const { formatDateTime } = useDate()

const entries = ref<RecordEntry[]>([])
const loading = ref(true)
const failed = ref(false)

async function load() {
  loading.value = true
  failed.value = false
  try {
    entries.value = await api.get<RecordEntry[]>(`/medical-records/patients/${props.patientId}`)
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
onMounted(load)

const place = (e: RecordEntry) => [e.doctor.specialty, locale.value === 'ru' ? (e.department?.nameRu ?? e.department?.name) : e.department?.name].filter(Boolean).join(' · ')
const legacyRows = (e: RecordEntry) => (['complaint', 'diagnosis', 'notes'] as const).filter((k) => e.legacy?.[k]).map((k) => ({ key: k, text: e.legacy![k] }))

const adding = ref<RecordEntry | null>(null)
const addOpen = ref(false)
const text = ref('')
const busy = ref(false)
function openAddendum(e: RecordEntry) {
  adding.value = e
  text.value = ''
  addOpen.value = true
}
async function addAddendum() {
  const entry = adding.value
  if (!entry?.note) return
  busy.value = true
  try {
    entry.note = await api.post(`/medical-records/notes/${entry.note.id}/addenda`, { text: text.value.trim() })
    addOpen.value = false
    toast.add({ title: t('medicalRecords.addendumSaved'), color: 'success', icon: 'i-lucide-check' })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div>
    <div v-if="loading" class="space-y-3"><USkeleton v-for="i in 3" :key="i" class="h-28" /></div>
    <EmptyState v-else-if="failed" :title="t('medicalRecords.loadFailed')" icon="i-lucide-circle-alert">
      <UButton :label="t('common.retry')" @click="load" />
    </EmptyState>
    <EmptyState v-else-if="!entries.length" :title="t('medicalRecords.empty')" icon="i-lucide-stethoscope" />
    <ol v-else class="space-y-3">
      <li v-for="e in entries" :key="e.visitId">
        <UCard :ui="{ body: 'p-4 sm:p-4' }">
          <div class="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="font-semibold text-highlighted">{{ formatDateTime(e.startedAt) }} · {{ e.doctor.name }}</p>
              <p class="text-xs text-muted">{{ place(e) }}</p>
              <p v-if="e.services.length" class="text-xs text-muted">{{ e.services.join(', ') }}</p>
            </div>
            <UBadge v-if="e.draft" color="warning" variant="subtle" size="sm">{{ t('medicalRecords.notSigned') }}</UBadge>
            <UBadge v-else-if="e.status === 'CANCELLED'" color="neutral" variant="subtle" size="sm">{{ t('medicalRecords.cancelled') }}</UBadge>
          </div>
          <p v-if="!e.readable" class="flex items-center gap-1.5 text-sm text-muted"><UIcon name="i-lucide-lock" class="size-4 shrink-0" />{{ t('medicalRecords.closed') }}</p>
          <template v-else>
            <NoteText v-if="e.note" :note="e.note" />
            <div v-if="e.legacy" class="space-y-3 text-sm" :class="e.note && 'mt-3'">
              <div v-for="r in legacyRows(e)" :key="r.key">
                <p class="text-xs font-medium text-muted">{{ t(`visits.${r.key}`) }}</p>
                <p class="whitespace-pre-wrap break-words text-highlighted">{{ r.text }}</p>
              </div>
            </div>
            <p v-if="!e.note && !e.legacy" class="text-sm text-muted">{{ t(e.draft ? 'medicalRecords.draftHidden' : 'medicalRecords.noNote') }}</p>
            <div v-if="e.note?.signedAt" class="mt-3 flex flex-wrap gap-2">
              <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-printer" :label="t('medicalRecords.print')" @click="api.openBlob(`/medical-records/visits/${e.visitId}/summary`)" />
              <UButton v-if="e.canAddAddendum" size="sm" color="neutral" variant="outline" icon="i-lucide-plus" :label="t('medicalRecords.addAddendum')" @click="openAddendum(e)" />
            </div>
          </template>
        </UCard>
      </li>
    </ol>

    <UModal v-model:open="addOpen" :title="t('medicalRecords.addAddendum')" :description="t('medicalRecords.addendumHint')">
      <template #body><UTextarea v-model="text" :rows="4" :maxlength="10000" autoresize autofocus class="w-full" :aria-label="t('medicalRecords.addendum')" /></template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="addOpen = false" />
          <UButton icon="i-lucide-signature" :loading="busy" :disabled="text.trim().length < 2" :label="t('medicalRecords.sign')" @click="addAddendum" />
        </div>
      </template>
    </UModal>
  </div>
</template>
