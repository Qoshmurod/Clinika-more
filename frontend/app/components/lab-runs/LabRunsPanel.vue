<script setup lang="ts">
import type { RunListItem, RunStatus } from '~/types/runs'

/** ELISA and PCR runs, and the assay setups they are read with. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const { formatDate } = useDate()

const LIMIT = 50
const canEnter = computed(() => auth.can('LAB_REPORTS_ENTER'))
const status = ref<RunStatus | undefined>()
const search = ref('')
const page = ref(1)
const total = ref(0)
const items = ref<RunListItem[]>([])
const loading = ref(false)
let request = 0
async function load() {
  const current = ++request
  loading.value = true
  try {
    const res = await api.list<RunListItem>('/lab-runs', { status: status.value, search: search.value || undefined, page: page.value, limit: LIMIT })
    if (current !== request) return
    items.value = res.data
    total.value = res.meta?.total ?? res.data.length
  } finally {
    if (current === request) loading.value = false
  }
}
onMounted(load)
watch(page, load)
const reload = () => {
  if (page.value === 1) void load()
  else page.value = 1
}
watch(status, reload)
watchDebounced(search, reload, { debounce: 300 })

const statusItems = computed(() => (['DRAFT', 'COMPLETED', 'CANCELLED'] as const).map((value) => ({ value, label: t(`runs.status.${value}`) })))
const editorOpen = ref(false)
const editingId = ref<string | null>(null)
function openRun(id: string | null) {
  editingId.value = id
  editorOpen.value = true
}
</script>

<template>
  <div class="space-y-4">
    <PageSection :title="t('runs.title')" :description="t('runs.hint')" icon="i-lucide-grid-3x3">
      <template #actions>
        <UInput v-model="search" size="sm" icon="i-lucide-search" :placeholder="t('runs.search')" />
        <FilterSelect v-model="status" :items="statusItems" icon="i-lucide-filter" />
        <UButton v-if="canEnter" size="sm" icon="i-lucide-plus" :label="t('runs.add')" @click="openRun(null)" />
      </template>
      <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-10" /></div>
      <EmptyState v-else-if="!items.length" icon="i-lucide-grid-3x3" :title="t('runs.empty')" compact />
      <ul v-else class="divide-y divide-default">
        <li v-for="r in items" :key="r.id">
          <button type="button" class="flex w-full cursor-pointer flex-wrap items-center gap-3 py-2 text-left hover:bg-elevated/50" @click="openRun(r.id)">
            <span class="w-28 shrink-0 font-mono font-semibold">№ {{ r.runNumber }}</span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-medium">{{ r.assayName }} <span class="text-xs text-muted">{{ t(`runs.method.${r.method}`) }}</span></span>
              <span class="block truncate text-xs text-muted">
                {{ formatDate(r.day) }} · {{ t('runs.samplesCount', { n: r.samples }) }}<template v-if="r.kitLot"> · {{ t('runs.kitLot') }}: {{ r.kitLot }}</template>
              </span>
            </span>
            <UBadge v-if="r.status === 'COMPLETED' && r.positive" color="error" variant="subtle" :label="t('runs.positiveCount', { n: r.positive })" />
            <UBadge v-if="r.isValid === false" color="error" variant="solid" :label="t('runs.controlsFailed')" />
            <UBadge :color="RUN_STATUS_COLOR[r.status]" variant="subtle" :label="t(`runs.status.${r.status}`)" />
          </button>
        </li>
      </ul>
      <UPagination v-if="total > LIMIT" v-model:page="page" :total="total" :items-per-page="LIMIT" class="mt-3" />
    </PageSection>
    <LabAssays />
    <LabRunEditor v-model:open="editorOpen" :run-id="editingId" @changed="load" />
  </div>
</template>
