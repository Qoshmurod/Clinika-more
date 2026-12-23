<script setup lang="ts">
import type { LabTestView } from '~/types/lab'

/** Analytes with reference ranges, and which analytes each lab service prints. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { store, serviceOptions } = useLookupOptions()

const tests = ref<LabTestView[]>([])
const search = ref('')
const loading = ref(false)
const canManage = computed(() => auth.canShared('LAB_TESTS_MANAGE'))
async function load() {
  loading.value = true
  try {
    tests.value = await api.get<LabTestView[]>('/lab-tests', { limit: 100, search: search.value || undefined, sortBy: 'sortOrder', sortOrder: 'ASC' })
  } finally {
    loading.value = false
  }
}
onMounted(() => {
  void load()
  void store.loadServices().catch(() => undefined)
})
watchDebounced(search, load, { debounce: 300 })

const modalOpen = ref(false)
const editing = ref<LabTestView | null>(null)
function openTest(x: LabTestView | null) {
  editing.value = x
  modalOpen.value = true
}
const rangeText = (x: LabTestView) =>
  x.ranges
    .map((r) => (r.normalText ? r.normalText : `${r.low ?? ''}–${r.high ?? ''}`) + (r.gender ? ` (${t(`enums.gender.${r.gender}`)})` : ''))
    .join('; ') || '—'

// ---- service → tests ----
const mapOpen = ref(false)
const mapServiceId = ref<string | undefined>()
const mapTestIds = ref<string[]>([])
const saving = ref(false)
watch(mapServiceId, async (id) => {
  mapTestIds.value = id ? (await api.get<LabTestView[]>(`/lab-tests/by-service/${id}`)).map((x) => x.id) : []
})
const testItems = computed(() => tests.value.filter((x) => x.isActive).map((x) => ({ value: x.id, label: `${x.code} · ${x.name}` })))
async function saveMap() {
  if (!mapServiceId.value) return
  saving.value = true
  try {
    await api.put(`/lab-tests/by-service/${mapServiceId.value}`, { testIds: mapTestIds.value })
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    mapOpen.value = false
    await load()
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-2">
      <UInput v-model="search" icon="i-lucide-search" :placeholder="t('laboratory.tests.search')" class="w-full sm:w-72" />
      <div class="flex-1" />
      <UButton v-if="canManage" color="neutral" variant="outline" icon="i-lucide-link" :label="t('laboratory.tests.serviceTests')" @click="mapOpen = true" />
      <UButton v-if="canManage" icon="i-lucide-plus" :label="t('laboratory.tests.create')" @click="openTest(null)" />
    </div>
    <PageSection>
      <div v-if="loading && !tests.length" class="space-y-2"><USkeleton v-for="i in 5" :key="i" class="h-8" /></div>
      <EmptyState v-else-if="!tests.length" icon="i-lucide-list" :title="t('laboratory.tests.empty')" compact />
      <table v-else class="w-full text-sm">
        <thead class="text-left text-xs text-muted">
          <tr>
            <th class="py-2 pr-3">{{ t('laboratory.tests.code') }}</th>
            <th class="py-2 pr-3">{{ t('laboratory.tests.name') }}</th>
            <th class="py-2 pr-3">{{ t('laboratory.reports.unit') }}</th>
            <th class="py-2 pr-3">{{ t('laboratory.reports.reference') }}</th>
            <th class="py-2">{{ t('laboratory.tests.inServices') }}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-default">
          <tr v-for="x in tests" :key="x.id" :class="{ 'cursor-pointer hover:bg-elevated/50': canManage, 'opacity-50': !x.isActive }" @click="canManage && openTest(x)">
            <td class="py-2 pr-3 font-mono font-semibold">{{ x.code }}</td>
            <td class="py-2 pr-3">{{ x.name }}</td>
            <td class="py-2 pr-3 text-muted">{{ x.unit ?? '' }}</td>
            <td class="py-2 pr-3 text-xs text-muted">{{ rangeText(x) }}</td>
            <td class="py-2 text-xs text-muted">{{ x.services.map((s) => s.name).join(', ') || '—' }}</td>
          </tr>
        </tbody>
      </table>
    </PageSection>
    <RequirementSets v-if="auth.can('LAB_TESTS_MANAGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE')" />
    <MicrobiologyCatalog v-if="auth.can('LAB_TESTS_MANAGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE')" />
    <LabTestModal v-model:open="modalOpen" :test="editing" @saved="load" />
    <UModal v-model:open="mapOpen" :title="t('laboratory.tests.serviceTests')" :description="t('laboratory.tests.serviceTestsHint')">
      <template #body>
        <div class="space-y-3">
          <UFormField :label="t('labControl.norms.service')"><USelectMenu v-model="mapServiceId" :items="serviceOptions" value-key="value" class="w-full" /></UFormField>
          <UFormField v-if="mapServiceId" :label="t('laboratory.tests.testsOfService')">
            <USelectMenu v-model="mapTestIds" :items="testItems" value-key="value" multiple class="w-full" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="mapOpen = false" />
          <UButton icon="i-lucide-save" :loading="saving" :disabled="!mapServiceId" :label="t('common.save')" @click="saveMap" />
        </div>
      </template>
    </UModal>
  </div>
</template>
