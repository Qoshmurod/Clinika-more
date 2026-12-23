<script setup lang="ts">
import type { HygieneProgram } from '~/types/hygiene'

/** Training programs. The pass mark, validity and certificate wording are the organization's own; none is filled in for them. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()

const canManage = computed(() => auth.canShared('HYGIENE_TRAINING_APPROVE'))
const programs = ref<HygieneProgram[] | null>(null)
const load = async () => {
  programs.value = await api.get<HygieneProgram[]>('/hygiene-training/programs')
}
onMounted(load)

const open = ref(false)
const saving = ref(false)
const editingId = ref<string | null>(null)
const form = reactive({ name: '', audience: '', hours: '', passPercent: '', validityMonths: '', certificateTitle: '', certificateText: '', isActive: true })
const NUMBERS = [
  { key: 'hours', max: 1000 },
  { key: 'passPercent', max: 100 },
  { key: 'validityMonths', max: 600 },
] as const
function edit(p: HygieneProgram | null) {
  editingId.value = p?.id ?? null
  Object.assign(form, {
    name: p?.name ?? '',
    audience: p?.audience ?? '',
    hours: String(p?.hours ?? ''),
    passPercent: String(p?.passPercent ?? ''),
    validityMonths: String(p?.validityMonths ?? ''),
    certificateTitle: p?.certificateTitle ?? '',
    certificateText: p?.certificateText ?? '',
    isActive: p?.isActive ?? true,
  })
  open.value = true
}
async function save() {
  if (form.name.trim().length < 2) return
  saving.value = true
  try {
    const number = (v: string | number) => (String(v).trim() ? Number(v) : null)
    const body = { ...form, hours: number(form.hours), passPercent: number(form.passPercent), validityMonths: number(form.validityMonths) }
    if (editingId.value) await api.put(`/hygiene-training/programs/${editingId.value}`, body)
    else await api.post('/hygiene-training/programs', body)
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    await load()
  } finally {
    saving.value = false
  }
}
const details = (p: HygieneProgram) =>
  [
    p.audience,
    p.hours && t('hygiene.programs.hoursValue', { n: p.hours }),
    p.passPercent ? t('hygiene.programs.passValue', { n: p.passPercent }) : t('hygiene.programs.trainerDecides'),
    p.validityMonths ? t('hygiene.programs.validityValue', { n: p.validityMonths }) : t('hygiene.programs.noEnd'),
  ]
    .filter(Boolean)
    .join(' · ')
</script>

<template>
  <PageSection :title="t('hygiene.tabs.programs')" :description="t('hygiene.programs.hint')" icon="i-lucide-book-open">
    <template v-if="canManage" #actions><UButton size="sm" icon="i-lucide-plus" :label="t('hygiene.programs.add')" @click="edit(null)" /></template>
    <div v-if="!programs" class="space-y-2"><USkeleton v-for="i in 3" :key="i" class="h-10" /></div>
    <EmptyState v-else-if="!programs.length" icon="i-lucide-book-open" :title="t('hygiene.programs.empty')" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="p in programs" :key="p.id" class="flex flex-wrap items-center gap-3 py-2" :class="{ 'opacity-50': !p.isActive }">
        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium">{{ p.name }}</p>
          <p class="text-xs text-muted">{{ details(p) }}</p>
        </div>
        <UBadge v-if="!p.certificateTitle" color="warning" variant="subtle" :label="t('hygiene.programs.noForm')" />
        <UButton v-if="canManage" size="xs" color="neutral" variant="ghost" :label="t('common.edit')" @click="edit(p)" />
      </li>
    </ul>
    <UModal v-model:open="open" :title="t(editingId ? 'hygiene.programs.edit' : 'hygiene.programs.add')" :description="t('hygiene.programs.hint')">
      <template #body>
        <div class="space-y-3">
          <UFormField :label="t('hygiene.programs.name')" required><UInput v-model="form.name" :maxlength="200" class="w-full" /></UFormField>
          <UFormField :label="t('hygiene.programs.audience')"><UInput v-model="form.audience" :maxlength="500" class="w-full" /></UFormField>
          <div class="grid gap-3 sm:grid-cols-3">
            <UFormField v-for="f in NUMBERS" :key="f.key" :label="t(`hygiene.programs.${f.key}`)"><UInput v-model="form[f.key]" type="number" min="1" :max="f.max" class="w-full" /></UFormField>
          </div>
          <p class="text-xs text-muted">{{ t('hygiene.programs.emptyMeans') }}</p>
          <UFormField :label="t('hygiene.programs.certificateTitle')" :hint="t('hygiene.programs.certificateTitleHint')"><UInput v-model="form.certificateTitle" :maxlength="200" class="w-full" /></UFormField>
          <UFormField :label="t('hygiene.programs.certificateText')"><UTextarea v-model="form.certificateText" :rows="3" :maxlength="1000" class="w-full" /></UFormField>
          <USwitch v-model="form.isActive" :label="t('common.active')" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-save" :loading="saving" :disabled="form.name.trim().length < 2" :label="t('common.save')" @click="save" />
        </div>
      </template>
    </UModal>
  </PageSection>
</template>
