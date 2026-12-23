<script setup lang="ts">
import type { LabJournal } from '~/types/registers'

/** Registration journals in the laboratory's own layout: preview for a period and Excel for printing. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const { isoDate, startOfMonth } = useDate()

const LIMIT = 50
const canManage = computed(() => auth.canShared('LAB_TESTS_MANAGE'))
const journals = ref<LabJournal[] | null>(null)
const selectedId = ref<string | undefined>()
const selected = computed(() => journals.value?.find((j) => j.id === selectedId.value))
const items = computed(() => (journals.value ?? []).filter((j) => j.isActive || canManage.value).map((j) => ({ value: j.id, label: j.isActive ? j.name : `${j.name} (${t('common.inactive')})` })))
const period = reactive({ dateFrom: startOfMonth(), dateTo: isoDate() })
const page = ref(1)
const total = ref(0)
const rows = ref<string[][]>([])
const loading = ref(false)

let request = 0
async function loadRows() {
  if (!selected.value || !period.dateFrom || !period.dateTo) return
  const current = ++request
  loading.value = true
  try {
    const res = await api.list<string[]>(`/lab-journals/${selected.value.id}/rows`, { ...period, page: page.value, limit: LIMIT })
    if (current !== request) return
    rows.value = res.data
    total.value = res.meta?.total ?? res.data.length
  } finally {
    if (current === request) loading.value = false
  }
}
async function load(id?: string) {
  journals.value = await api.get<LabJournal[]>('/lab-journals')
  selectedId.value = id ?? selected.value?.id ?? journals.value.find((j) => j.isActive)?.id
  await loadRows()
}
onMounted(() => load())
watch(page, loadRows)
watchDebounced([selectedId, period], () => {
  if (page.value === 1) void loadRows()
  else page.value = 1
}, { debounce: 300, deep: true })

const exporting = ref(false)
async function exportXlsx() {
  if (!selected.value) return
  exporting.value = true
  try {
    await api.download(`/lab-journals/${selected.value.id}/export`, { ...period }, 'jurnal.xlsx')
  } finally {
    exporting.value = false
  }
}

const editorOpen = ref(false)
const editing = ref<LabJournal | null>(null)
function edit(j: LabJournal | null) {
  editing.value = j
  editorOpen.value = true
}
</script>

<template>
  <PageSection :title="t('registers.tabs.journals')" :description="t('registers.journals.hint')" icon="i-lucide-notebook-text">
    <template #actions>
      <USelectMenu v-if="items.length" v-model="selectedId" :items="items" value-key="value" size="sm" class="w-64" />
      <UInput v-model="period.dateFrom" type="date" size="sm" :aria-label="t('common.dateFrom')" />
      <UInput v-model="period.dateTo" type="date" size="sm" :aria-label="t('common.dateTo')" />
      <UButton v-if="selected" size="sm" icon="i-lucide-download" :loading="exporting" label="Excel" @click="exportXlsx" />
      <UButton v-if="selected && canManage" size="sm" color="neutral" variant="soft" icon="i-lucide-settings-2" :label="t('registers.journals.edit')" @click="edit(selected)" />
      <UButton v-if="canManage" size="sm" variant="soft" icon="i-lucide-plus" :label="t('registers.journals.add')" @click="edit(null)" />
    </template>
    <div v-if="!journals || (loading && !rows.length)" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-8" /></div>
    <EmptyState v-else-if="!selected" icon="i-lucide-notebook-text" :title="t('registers.journals.none')" :description="t('registers.journals.noneHint')" compact />
    <EmptyState v-else-if="!rows.length" icon="i-lucide-notebook-text" :title="t('registers.journals.empty')" compact />
    <div v-else class="overflow-x-auto">
      <table class="w-full text-xs">
        <thead class="text-left text-muted">
          <tr><th v-for="(c, i) in selected.columns" :key="i" class="py-2 pr-3 align-bottom font-medium">{{ c.title }}</th></tr>
        </thead>
        <tbody class="divide-y divide-default">
          <tr v-for="(row, r) in rows" :key="r">
            <td v-for="(cell, i) in row" :key="i" class="max-w-80 min-w-10 py-1.5 pr-3 align-top">{{ cell }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <UPagination v-if="total > LIMIT" v-model:page="page" :total="total" :items-per-page="LIMIT" class="mt-3" />
    <LabJournalEditor v-model:open="editorOpen" :journal="editing" @saved="load" />
  </PageSection>
</template>
