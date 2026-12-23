<script setup lang="ts">
import type { NoteDraft } from '~/types/medical-records'

/** The doctor's drafts that still wait for a signature. Hidden when there are none. */
const { t } = useI18n()
const api = useApi()
const { formatDateTime } = useDate()
const rows = ref<NoteDraft[]>([])
const editing = ref<NoteDraft | null>(null)
const open = ref(false)

async function reload() {
  try {
    rows.value = await api.get<NoteDraft[]>('/medical-records/drafts')
  } catch {
    rows.value = []
  }
}
onMounted(reload)
defineExpose({ reload })

function edit(row: NoteDraft) {
  editing.value = row
  open.value = true
}
</script>

<template>
  <PageSection v-if="rows.length" :title="t('medicalRecords.unsigned')" :description="t('medicalRecords.unsignedHint')" icon="i-lucide-file-pen-line">
    <ul class="divide-y divide-default">
      <li v-for="d in rows" :key="d.ticketId" class="flex items-center gap-4 py-2.5">
        <span class="w-14 shrink-0 font-mono text-lg font-bold text-highlighted">{{ d.ticketNumber }}</span>
        <span class="min-w-0 flex-1">
          <span class="block truncate font-medium">{{ personName(d.patient, true) }}</span>
          <span class="block truncate text-xs text-muted">{{ formatDateTime(d.startedAt) }}</span>
        </span>
        <UButton color="neutral" variant="outline" icon="i-lucide-pencil" :label="t('common.open')" @click="edit(d)" />
      </li>
    </ul>
    <VisitNoteModal v-model:open="open" :ticket-id="editing?.ticketId ?? null" :title="t('medicalRecords.note')" :patient-name="editing ? personName(editing.patient, true) : ''" @saved="reload" />
  </PageSection>
</template>
