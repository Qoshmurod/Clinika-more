<script setup lang="ts">
import { JOURNAL_COLUMN_KEYS } from '~/types/registers'
import type { JournalColumnKey, JournalSource, LabJournal } from '~/types/registers'

/** Journal layout: which samples, which columns in what order, and the headings of the laboratory's own form. */
const props = defineProps<{ journal: LabJournal | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [id: string] }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { store, serviceOptions } = useLookupOptions()

const SOURCES: JournalSource[] = ['ALL', 'PATIENT', 'SITE']
const START: JournalColumnKey[] = ['NUMBER', 'RECEIVED_AT', 'BARCODE', 'SUBJECT', 'SAMPLE_TYPE', 'RESULT', 'RESULT_AT', 'PERFORMED_BY']
const form = reactive({ name: '', source: 'ALL' as JournalSource, serviceIds: [] as string[], isActive: true })
const columns = ref<{ key: JournalColumnKey; title: string }[]>([])
const saving = ref(false)
const label = (key: JournalColumnKey) => t(`registers.journals.columns.${key}`)
watch(open, (o) => {
  if (!o) return
  const j = props.journal
  Object.assign(form, { name: j?.name ?? '', source: j?.source ?? 'ALL', serviceIds: [...(j?.serviceIds ?? [])], isActive: j?.isActive ?? true })
  columns.value = j ? j.columns.map((c) => ({ ...c })) : START.map((key) => ({ key, title: label(key) }))
  void store.loadServices().catch(() => undefined)
})

const sourceItems = computed(() => SOURCES.map((value) => ({ value, label: t(`registers.journals.source.${value}`) })))
const free = computed(() => JOURNAL_COLUMN_KEYS.filter((k) => k === 'EMPTY' || !columns.value.some((c) => c.key === k)).map((value) => ({ value, label: label(value) })))
const adding = ref<JournalColumnKey | undefined>()
watch(adding, (key) => {
  if (!key) return
  columns.value.push({ key, title: key === 'EMPTY' ? '' : label(key) })
  void nextTick(() => (adding.value = undefined))
})
function move(i: number, by: -1 | 1) {
  const [c] = columns.value.splice(i, 1)
  if (c) columns.value.splice(i + by, 0, c)
}
const valid = computed(() => form.name.trim().length >= 2 && columns.value.length > 0 && columns.value.every((c) => c.title.trim()))
async function save() {
  if (!valid.value) return
  saving.value = true
  try {
    const body = { ...form, columns: columns.value }
    const saved = props.journal ? await api.put<LabJournal>(`/lab-journals/${props.journal.id}`, body) : await api.post<LabJournal>('/lab-journals', body)
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    emit('saved', saved.id)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="t(props.journal ? 'registers.journals.edit' : 'registers.journals.add')" :description="t('registers.journals.editorHint')" :ui="{ content: 'sm:max-w-2xl' }">
    <template #body>
      <div class="space-y-4">
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField :label="t('registers.journals.name')" required><UInput v-model="form.name" :maxlength="200" class="w-full" /></UFormField>
          <UFormField :label="t('registers.journals.samples')"><USelect v-model="form.source" :items="sourceItems" class="w-full" /></UFormField>
        </div>
        <UFormField :label="t('registers.journals.services')" :help="t('registers.journals.servicesHint')">
          <USelectMenu v-model="form.serviceIds" :items="serviceOptions" value-key="value" multiple class="w-full" />
        </UFormField>
        <div>
          <h4 class="mb-2 text-sm font-semibold">{{ t('registers.journals.columnsTitle') }}</h4>
          <ul class="space-y-1.5">
            <li v-for="(c, i) in columns" :key="i" class="flex items-center gap-1.5">
              <UInput v-model="c.title" size="sm" :maxlength="200" :placeholder="t('registers.journals.heading')" :aria-label="`${t('registers.journals.heading')}: ${label(c.key)}`" class="flex-1" />
              <span class="hidden w-40 truncate text-xs text-muted sm:block">{{ label(c.key) }}</span>
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-arrow-up" :disabled="i === 0" :aria-label="t('registers.journals.up')" @click="move(i, -1)" />
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-arrow-down" :disabled="i === columns.length - 1" :aria-label="t('registers.journals.down')" @click="move(i, 1)" />
              <UButton size="xs" color="error" variant="ghost" icon="i-lucide-x" :aria-label="t('common.remove')" @click="columns.splice(i, 1)" />
            </li>
          </ul>
          <USelectMenu v-if="columns.length < 30" v-model="adding" :items="free" value-key="value" size="sm" icon="i-lucide-plus" :placeholder="t('registers.journals.addColumn')" class="mt-2 w-64" />
        </div>
        <USwitch v-model="form.isActive" :label="t('common.active')" />
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton icon="i-lucide-save" :loading="saving" :disabled="!valid" :label="t('common.save')" @click="save" />
      </div>
    </template>
  </UModal>
</template>
