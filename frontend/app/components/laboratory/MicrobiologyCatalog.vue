<script setup lang="ts">
import type { MicrobiologyCatalog } from '~/types/lab'

/** The laboratory's own lists: microorganisms it reports, with the antibiotics tested for each. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()

const canManage = computed(() => auth.canShared('LAB_TESTS_MANAGE'))
const catalog = ref<MicrobiologyCatalog | null>(null)
onMounted(async () => {
  catalog.value = await api.get<MicrobiologyCatalog>('/lab-microbiology')
})
const antibioticName = (id: string) => catalog.value?.antibiotics.find((a) => a.id === id)?.name ?? ''

type Kind = 'organisms' | 'antibiotics'
const open = ref(false)
const saving = ref(false)
const kind = ref<Kind>('organisms')
const editingId = ref<string | null>(null)
const form = reactive({ name: '', isActive: true, isReportable: false, antibioticIds: [] as string[] })
const panelItems = computed(() => (catalog.value?.antibiotics ?? []).filter((a) => a.isActive || form.antibioticIds.includes(a.id)).map((a) => ({ value: a.id, label: a.name })))
function edit(k: Kind, x: { id: string; name: string; isActive: boolean; isReportable?: boolean; antibioticIds?: string[] } | null) {
  kind.value = k
  editingId.value = x?.id ?? null
  Object.assign(form, { name: x?.name ?? '', isActive: x?.isActive ?? true, isReportable: x?.isReportable ?? false, antibioticIds: [...(x?.antibioticIds ?? [])] })
  open.value = true
}
async function save() {
  if (!form.name.trim()) return
  saving.value = true
  try {
    const body = { name: form.name, isActive: form.isActive, ...(kind.value === 'organisms' ? { antibioticIds: form.antibioticIds, isReportable: form.isReportable } : {}) }
    const url = `/lab-microbiology/${kind.value}`
    catalog.value = editingId.value ? await api.put<MicrobiologyCatalog>(`${url}/${editingId.value}`, body) : await api.post<MicrobiologyCatalog>(url, body)
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PageSection :title="t('laboratory.microbiology.title')" :description="t('laboratory.microbiology.hint')" icon="i-lucide-microscope">
    <USkeleton v-if="!catalog" class="h-10" />
    <div v-else class="grid gap-6 md:grid-cols-2">
      <section v-for="k in (['organisms', 'antibiotics'] as const)" :key="k">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-sm font-semibold">{{ t(`laboratory.microbiology.${k}`) }}</h3>
          <UButton v-if="canManage" size="xs" variant="soft" icon="i-lucide-plus" :label="t(k === 'organisms' ? 'laboratory.microbiology.addOrganism' : 'laboratory.microbiology.addAntibiotic')" @click="edit(k, null)" />
        </div>
        <p v-if="!catalog[k].length" class="py-2 text-sm text-muted">{{ t('laboratory.microbiology.empty') }}</p>
        <ul v-else class="max-h-80 divide-y divide-default overflow-y-auto">
          <li v-for="x in catalog[k]" :key="x.id" class="flex items-center gap-2 py-1.5" :class="{ 'opacity-50': !x.isActive }">
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm">{{ x.name }}</p>
              <p v-if="'antibioticIds' in x && x.antibioticIds.length" class="truncate text-xs text-muted">{{ x.antibioticIds.map(antibioticName).join(', ') }}</p>
            </div>
            <UBadge v-if="'isReportable' in x && x.isReportable" color="error" variant="subtle" size="sm" :label="t('laboratory.microbiology.reportable')" />
            <UButton v-if="canManage" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="`${t('common.edit')}: ${x.name}`" @click="edit(k, x)" />
          </li>
        </ul>
      </section>
    </div>

    <UModal v-model:open="open" :title="t(`laboratory.microbiology.${kind === 'organisms' ? 'organism' : 'antibiotic'}`)">
      <template #body>
        <div class="space-y-3">
          <UFormField :label="t('laboratory.tests.name')" required><UInput v-model="form.name" :maxlength="200" class="w-full" /></UFormField>
          <UFormField v-if="kind === 'organisms'" :label="t('laboratory.microbiology.panel')" :help="t('laboratory.microbiology.panelHint')">
            <USelectMenu v-model="form.antibioticIds" :items="panelItems" value-key="value" multiple class="w-full" />
          </UFormField>
          <USwitch v-if="kind === 'organisms'" v-model="form.isReportable" :label="t('laboratory.microbiology.reportable')" :description="t('laboratory.microbiology.reportableHint')" />
          <USwitch v-model="form.isActive" :label="form.isActive ? t('common.active') : t('common.inactive')" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-save" :loading="saving" :disabled="!form.name.trim()" :label="t('common.save')" @click="save" />
        </div>
      </template>
    </UModal>
  </PageSection>
</template>
