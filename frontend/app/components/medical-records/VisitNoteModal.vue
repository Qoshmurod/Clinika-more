<script setup lang="ts">
import type { MedicalNote, NoteTemplate } from '~/types/medical-records'
import { emptyNote, isDiagnosisCode, NOTE_FIELDS } from '~/types/medical-records'

/** The doctor's note of one visit. With `finishing` the same window also ends the visit (event `finish`). */
const props = defineProps<{ ticketId: string | null; title: string; patientName: string; finishing?: boolean }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: []; finish: [] }>()

const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { confirm } = useConfirm()

const note = ref<MedicalNote | null>(null)
const loading = ref(false)
const busy = ref(false)
const failed = ref(false)
const form = ref(emptyNote())
const templates = ref<NoteTemplate[]>([])

const signed = computed(() => note.value?.status === 'SIGNED')
const empty = computed(() => NOTE_FIELDS.every((f) => !form.value[f].trim()))
const dirty = computed(() => !signed.value && NOTE_FIELDS.some((f) => form.value[f].trim() !== (note.value?.[f] ?? '')))
const codeError = computed(() => !!form.value.diagnosisCode.trim() && !isDiagnosisCode(form.value.diagnosisCode))

function show(n: MedicalNote | null) {
  note.value = n
  form.value = Object.fromEntries(NOTE_FIELDS.map((f) => [f, n?.[f] ?? ''])) as typeof form.value
}
async function load() {
  if (!props.ticketId) return
  loading.value = true
  failed.value = false
  show(null)
  try {
    show(await api.get<MedicalNote | null>(`/medical-records/tickets/${props.ticketId}/note`))
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
/** Secondary: without templates the note is typed by hand. */
async function loadTemplates() {
  try {
    templates.value = await api.get<NoteTemplate[]>('/medical-records/templates', { forNote: true }, { toastError: false })
  } catch {
    templates.value = []
  }
}
watch(open, (v) => {
  if (!v) return
  void load()
  void loadTemplates()
})
/** Adds to what is typed, never replaces it. */
function applyTemplate(id: string | undefined) {
  const tpl = templates.value.find((x) => x.id === id)
  if (!tpl) return
  for (const f of NOTE_FIELDS) {
    const text = tpl[f]
    const typed = form.value[f].trim()
    if (!text || typed.includes(text)) continue
    if (!typed) form.value[f] = text
    else if (f !== 'diagnosisCode') form.value[f] = `${typed}\n${text}`
  }
}

const url = () => `/medical-records/tickets/${props.ticketId}/note`
const body = () => ({ version: note.value?.version ?? 0, ...Object.fromEntries(NOTE_FIELDS.map((f) => [f, form.value[f].trim() || null])) })

async function act(work: () => Promise<void>) {
  busy.value = true
  try {
    await work()
  } catch {
    // the error is already shown as a toast; the text stays in the form
  } finally {
    busy.value = false
  }
}
async function saveDraft() {
  if (dirty.value && !empty.value) show(await api.put<MedicalNote>(url(), body()))
}
const save = () =>
  act(async () => {
    await saveDraft()
    toast.add({ title: t('medicalRecords.draftSaved'), color: 'success', icon: 'i-lucide-check' })
    emit('saved')
    open.value = false
  })
const finishOnly = () =>
  act(async () => {
    await saveDraft()
    emit('finish')
  })
async function sign() {
  const r = await confirm({
    title: t('medicalRecords.signTitle'),
    description: t('medicalRecords.signHint'),
    confirmLabel: t('medicalRecords.sign'),
    icon: 'i-lucide-signature',
    color: 'primary',
  })
  if (!r.confirmed) return
  await act(async () => {
    show(await api.post<MedicalNote>(`${url()}/sign`, body()))
    toast.add({ title: t('medicalRecords.signedToast'), color: 'success', icon: 'i-lucide-check' })
    emit('saved')
    if (props.finishing) emit('finish')
    else open.value = false
  })
}

/** Text that is not saved yet is not lost by a click outside the window. */
async function close(value: boolean) {
  if (value || !dirty.value || busy.value) {
    open.value = value
    return
  }
  const r = await confirm({ title: t('medicalRecords.discardTitle'), description: t('medicalRecords.discardHint'), confirmLabel: t('medicalRecords.discard'), color: 'warning', icon: 'i-lucide-triangle-alert' })
  if (r.confirmed) open.value = false
}
</script>

<template>
  <UModal :open="open" :title="props.title" :description="props.patientName" :ui="{ content: 'sm:max-w-2xl' }" @update:open="close">
    <template #body>
      <div v-if="loading" class="space-y-3"><USkeleton v-for="i in 4" :key="i" class="h-14" /></div>
      <UAlert v-else-if="failed" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="t('medicalRecords.loadFailed')" :actions="[{ label: t('common.retry'), onClick: load }]" />
      <NoteText v-else-if="signed && note" :note="note" />
      <div v-else class="space-y-4">
        <UFormField v-if="templates.length" :label="t('medicalRecords.template')" :hint="t('medicalRecords.templateHint')">
          <USelectMenu :model-value="undefined" :items="templates.map((x) => ({ label: x.name, value: x.id }))" value-key="value" :placeholder="t('medicalRecords.chooseTemplate')" icon="i-lucide-file-text" class="w-full" @update:model-value="applyTemplate" />
        </UFormField>
        <NoteFields v-model="form" />
      </div>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t(signed ? 'medicalRecords.close' : 'common.cancel')" @click="close(false)" />
        <template v-if="!loading && !failed">
          <UButton v-if="props.finishing" :color="signed ? 'success' : 'neutral'" :variant="signed ? 'solid' : 'outline'" icon="i-lucide-check-check" :loading="busy" :disabled="codeError" :label="t(signed || empty ? 'queues.complete' : 'medicalRecords.draftAndFinish')" @click="finishOnly" />
          <UButton v-else-if="!signed" color="neutral" variant="outline" icon="i-lucide-save" :loading="busy" :disabled="!dirty || empty || codeError" :label="t('medicalRecords.saveDraft')" @click="save" />
          <UButton v-if="!signed" icon="i-lucide-signature" :loading="busy" :disabled="empty || codeError" :label="t(props.finishing ? 'medicalRecords.signAndFinish' : 'medicalRecords.sign')" @click="sign" />
        </template>
      </div>
    </template>
  </UModal>
</template>
