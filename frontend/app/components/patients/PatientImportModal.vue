<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { PatientDraft, PatientImportResult } from '~/types/api'
import { PATIENT_IMPORT_ACCEPT } from '~/utils/constants'

/** Excel / CSV import: file → preview (dry run: counts, detected columns, first rows, errors) → import (spec §8.3). */
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ imported: [number] }>()
const { t } = useI18n()
const toast = useToast()
const labels = useLabels()
const { formatDate } = useDate()
const { upload, uploading, checkSize } = useUpload()

const file = ref<File | null>(null)
const preview = ref<PatientImportResult | null>(null)

watch(open, (isOpen) => {
  if (!isOpen) return
  file.value = null
  preview.value = null
})
watch(file, () => (preview.value = null))

function send(dryRun: boolean) {
  const form = new FormData()
  form.append('file', file.value!)
  return upload<PatientImportResult>(`/patients/import?dryRun=${dryRun}`, form)
}

async function check() {
  if (!file.value) {
    toast.add({ title: t('patientImport.fileRequired'), color: 'warning', icon: 'i-lucide-circle-alert' })
    return
  }
  if (!checkSize(file.value)) return
  preview.value = await send(true)
}

async function commit() {
  const r = await send(false)
  toast.add({ title: t('patientImport.done', { n: r.created ?? 0 }), color: 'success', icon: 'i-lucide-check' })
  open.value = false
  emit('imported', r.created ?? 0)
}

const stats = computed(() => {
  const r = preview.value
  if (!r) return []
  return [
    { key: 'total', value: r.total, tone: 'text-muted', icon: 'i-lucide-rows-3' },
    { key: 'toCreate', value: r.toCreate, tone: 'text-success', icon: 'i-lucide-user-plus' },
    { key: 'duplicatesInDb', value: r.duplicatesInDb, tone: 'text-info', icon: 'i-lucide-database' },
    { key: 'duplicatesInFile', value: r.duplicatesInFile, tone: 'text-info', icon: 'i-lucide-copy' },
    { key: 'skipped', value: r.skipped, tone: r.skipped ? 'text-warning' : 'text-muted', icon: 'i-lucide-circle-slash' },
  ]
})
const columns = computed<TableColumn<PatientDraft>[]>(() => [
  { id: 'name', header: t('patients.patient') },
  { accessorKey: 'phone', header: t('person.phone') },
  { id: 'birth', header: t('person.birthDate') },
  { accessorKey: 'gender', header: t('person.gender') },
  { accessorKey: 'address', header: t('person.address') },
])
</script>

<template>
  <UModal v-model:open="open" :title="t('patientImport.title')" :ui="{ content: 'sm:max-w-4xl' }">
    <template #body>
      <div class="space-y-5">
        <UFormField :label="t('patientImport.file')" :description="t('patientImport.fileHint')">
          <UFileUpload v-model="file" :accept="PATIENT_IMPORT_ACCEPT" :file-image="false" layout="list" icon="i-lucide-sheet" :label="t('orgContracts.dropFile')" class="w-full" />
        </UFormField>
        <template v-if="preview">
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div v-for="s in stats" :key="s.key" class="rounded-lg border border-default p-3 text-center">
              <UIcon :name="s.icon" class="size-5" :class="s.tone" />
              <p class="mt-1 text-2xl font-semibold tabular text-highlighted">{{ s.value }}</p>
              <p class="text-xs text-muted">{{ t(`patientImport.stats.${s.key}`) }}</p>
            </div>
          </div>
          <div v-if="Object.keys(preview.columns).length" class="flex flex-wrap gap-2">
            <UBadge v-for="(header, field) in preview.columns" :key="field" color="neutral" variant="soft">
              {{ t(`orgContracts.fields.${field}`) }}: <span class="font-mono">{{ header }}</span>
            </UBadge>
          </div>
          <div v-if="preview.preview.length">
            <p class="mb-2 text-sm font-medium text-highlighted">{{ t('patientImport.preview', { n: preview.preview.length }) }}</p>
            <DataTable :data="preview.preview" :columns="columns" :paginate="false">
              <template #name-cell="{ row }">
                <span class="font-medium text-highlighted">{{ personName(row.original, true) }}</span>
              </template>
              <template #phone-cell="{ row }"><span class="tabular">{{ row.original.phone ?? '—' }}</span></template>
              <template #birth-cell="{ row }">
                <span class="tabular">{{ row.original.birthDate ? formatDate(row.original.birthDate) : row.original.birthYear ?? '—' }}</span>
              </template>
              <template #gender-cell="{ row }">{{ labels.gender(row.original.gender) }}</template>
              <template #address-cell="{ row }"><span class="line-clamp-1 max-w-48">{{ row.original.address ?? '—' }}</span></template>
            </DataTable>
          </div>
          <UAlert v-else color="warning" variant="subtle" icon="i-lucide-info" :title="t('patientImport.nothing')" />
          <div v-if="preview.errors.length">
            <p class="mb-2 text-sm font-medium text-highlighted">{{ t('orgContracts.import.errors') }}</p>
            <ul class="max-h-48 divide-y divide-default overflow-y-auto rounded-lg border border-default text-sm">
              <li v-for="e in preview.errors" :key="e.row" class="flex gap-3 px-3 py-2">
                <span class="w-20 shrink-0 tabular text-muted">{{ t('orgContracts.import.row', { n: e.row }) }}</span>
                <span>{{ e.message }}</span>
              </li>
            </ul>
          </div>
        </template>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-between gap-2">
        <span class="text-sm text-muted">{{ t('patientImport.dedupeHint') }}</span>
        <div class="flex gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton v-if="!preview" icon="i-lucide-scan-search" :loading="uploading" :label="t('patientImport.check')" @click="check" />
          <UButton
            v-else
            icon="i-lucide-file-down"
            color="success"
            :loading="uploading"
            :disabled="!preview.toCreate"
            :label="t('patientImport.commit', { n: preview.toCreate })"
            @click="commit"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>
