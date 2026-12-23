<script setup lang="ts">
import type { NoteTemplate } from '~/types/medical-records'
import { emptyNote, isDiagnosisCode, NOTE_FIELDS } from '~/types/medical-records'

definePageMeta({ permissions: ['MEDICAL_TEMPLATES_MANAGE'], shared: true, titleKey: 'nav.noteTemplates' })

const { t, locale } = useI18n()
const api = useApi()
const toast = useToast()
const { confirm } = useConfirm()
const lookups = useLookupsStore()

const rows = ref<NoteTemplate[] | null>(null)
const load = async () => {
  rows.value = await api.get<NoteTemplate[]>('/medical-records/templates')
}
onMounted(() => {
  void lookups.loadDepartments()
  void load()
})

const ALL = 'ALL'
const departments = computed(() => [
  { value: ALL, label: t('medicalRecords.templates.everyDepartment') },
  ...lookups.departments.map((d) => ({ value: d.id, label: (locale.value === 'ru' && d.nameRu) || d.name })),
])
const departmentName = (id: string | null) => departments.value.find((d) => d.value === (id ?? ALL))?.label ?? ''
const preview = (x: NoteTemplate) => [x.diagnosisCode, x.diagnosis, x.complaint, x.findings].filter(Boolean).join(' · ')

const open = ref(false)
const saving = ref(false)
const editing = ref<NoteTemplate | null>(null)
const name = ref('')
const departmentId = ref(ALL)
const form = ref(emptyNote())
const valid = computed(() => name.value.trim().length > 1 && NOTE_FIELDS.some((f) => form.value[f].trim()) && (!form.value.diagnosisCode.trim() || isDiagnosisCode(form.value.diagnosisCode)))
function edit(x: NoteTemplate | null) {
  editing.value = x
  name.value = x?.name ?? ''
  departmentId.value = x?.departmentId ?? ALL
  form.value = Object.fromEntries(NOTE_FIELDS.map((f) => [f, x?.[f] ?? ''])) as typeof form.value
  open.value = true
}
async function save() {
  saving.value = true
  try {
    const body = { name: name.value.trim(), departmentId: departmentId.value === ALL ? null : departmentId.value, ...Object.fromEntries(NOTE_FIELDS.map((f) => [f, form.value[f].trim() || null])) }
    if (editing.value) await api.put(`/medical-records/templates/${editing.value.id}`, body)
    else await api.post('/medical-records/templates', body)
    toast.add({ title: t('medicalRecords.templates.saved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    await load()
  } finally {
    saving.value = false
  }
}
async function remove(x: NoteTemplate) {
  const r = await confirm({ title: t('medicalRecords.templates.deleteTitle', { name: x.name }), description: t('medicalRecords.templates.deleteHint'), confirmLabel: t('medicalRecords.templates.delete'), color: 'error', icon: 'i-lucide-trash-2' })
  if (!r.confirmed) return
  await api.del(`/medical-records/templates/${x.id}`)
  await load()
}
</script>

<template>
  <AppPage :title="t('nav.noteTemplates')" :description="t('medicalRecords.templates.subtitle')">
    <template #actions><UButton icon="i-lucide-plus" :label="t('medicalRecords.templates.add')" @click="edit(null)" /></template>
    <UCard>
      <div v-if="!rows" class="space-y-2"><USkeleton v-for="i in 3" :key="i" class="h-12" /></div>
      <EmptyState v-else-if="!rows.length" icon="i-lucide-file-text" :title="t('medicalRecords.templates.empty')" :description="t('medicalRecords.templates.emptyHint')" />
      <ul v-else class="divide-y divide-default">
        <li v-for="x in rows" :key="x.id" class="flex items-center gap-3 py-2.5">
          <div class="min-w-0 flex-1">
            <p class="font-medium text-highlighted">{{ x.name }}</p>
            <p class="truncate text-xs text-muted">{{ preview(x) }}</p>
          </div>
          <UBadge color="neutral" variant="subtle" :label="departmentName(x.departmentId)" />
          <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="t('common.edit')" @click="edit(x)" />
          <UButton size="sm" color="error" variant="ghost" icon="i-lucide-trash-2" :aria-label="t('medicalRecords.templates.delete')" @click="remove(x)" />
        </li>
      </ul>
    </UCard>
    <UModal v-model:open="open" :title="t(editing ? 'medicalRecords.templates.edit' : 'medicalRecords.templates.add')" :description="t('medicalRecords.templates.formHint')" :ui="{ content: 'sm:max-w-2xl' }">
      <template #body>
        <div class="space-y-4">
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField :label="t('medicalRecords.templates.name')" required><UInput v-model="name" :maxlength="150" class="w-full" /></UFormField>
            <UFormField :label="t('medicalRecords.templates.department')"><USelectMenu v-model="departmentId" :items="departments" value-key="value" class="w-full" /></UFormField>
          </div>
          <NoteFields v-model="form" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-save" :loading="saving" :disabled="!valid" :label="t('common.save')" @click="save" />
        </div>
      </template>
    </UModal>
  </AppPage>
</template>
