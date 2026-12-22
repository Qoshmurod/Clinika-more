<script setup lang="ts">
import type { RequirementSetView, TestProtocolListItem, WaitingSample } from '~/types/lab'

/** Test protocols of site samples: samples waiting for one, drafts, waiting for the lab head, approved. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const { formatDateTime } = useDate()

const LIMIT = 50
const STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED'] as const
const statusColor = { DRAFT: 'neutral', SUBMITTED: 'warning', APPROVED: 'success' } as const
const canEnter = computed(() => auth.can('LAB_REPORTS_ENTER'))
const status = ref<string>(auth.can('LAB_REPORTS_ENTER') ? 'WAITING' : 'SUBMITTED')
const statusItems = computed(() => [{ value: 'WAITING', label: t('laboratory.protocols.waiting') }, ...STATUSES.map((value) => ({ value, label: t(`laboratory.reports.status.${value}`) }))])
const search = ref('')
const page = ref(1)
const total = ref(0)
const waiting = ref<WaitingSample[]>([])
const items = ref<TestProtocolListItem[]>([])
const loading = ref(false)

let request = 0
async function load() {
  const current = ++request
  loading.value = true
  try {
    const query = { search: search.value || undefined, page: page.value, limit: LIMIT }
    if (status.value === 'WAITING') {
      const res = await api.list<WaitingSample>('/test-protocols/waiting', query)
      if (current !== request) return
      waiting.value = res.data
      items.value = []
      total.value = res.meta?.total ?? res.data.length
    } else {
      const res = await api.list<TestProtocolListItem>('/test-protocols', { ...query, status: status.value })
      if (current !== request) return
      items.value = res.data
      waiting.value = []
      total.value = res.meta?.total ?? res.data.length
    }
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

const editorOpen = ref(false)
const editingId = ref<string | null>(null)
function openProtocol(id: string) {
  editingId.value = id
  editorOpen.value = true
}

// ---- start a protocol: choose the requirements for this kind of sample ----
const startOpen = ref(false)
const starting = ref(false)
const sample = ref<WaitingSample | null>(null)
const sets = ref<RequirementSetView[] | null>(null)
const setId = ref<string | undefined>()
const chosen = computed(() => sets.value?.find((s) => s.id === setId.value))
async function openStart(s: WaitingSample) {
  sample.value = s
  sets.value = null
  setId.value = undefined
  startOpen.value = true
  sets.value = await api.get<RequirementSetView[]>('/requirement-sets', { kind: s.kind, active: true })
  if (sets.value.length === 1) setId.value = sets.value[0]!.id
}
async function start() {
  if (!sample.value || !setId.value) return
  starting.value = true
  try {
    const { id } = await api.post<{ id: string }>('/test-protocols', { sampleId: sample.value.id, requirementSetId: setId.value })
    startOpen.value = false
    openProtocol(id)
    void load()
  } finally {
    starting.value = false
  }
}
</script>

<template>
  <PageSection :title="t('laboratory.protocols.title')" icon="i-lucide-file-badge">
    <template #actions>
      <UInput v-model="search" size="sm" icon="i-lucide-search" :placeholder="t('laboratory.protocols.search')" />
      <USelect v-model="status" size="sm" :items="statusItems" icon="i-lucide-filter" class="min-w-44" />
    </template>
    <div v-if="loading && !items.length && !waiting.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-10" /></div>
    <EmptyState v-else-if="!items.length && !waiting.length" icon="i-lucide-file-badge" :title="t(status === 'WAITING' ? 'laboratory.protocols.noneWaiting' : 'laboratory.protocols.empty')" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="s in waiting" :key="s.id" class="flex flex-wrap items-center gap-3 py-2">
        <span class="w-36 shrink-0 font-mono font-semibold">{{ s.barcode }}</span>
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium">{{ s.name }} <span class="text-xs text-muted">{{ t(`laboratory.acts.kinds.${s.kind}`) }}</span></p>
          <p class="truncate text-xs text-muted">{{ s.organization }} · № {{ s.actNumber }} · {{ formatDateTime(s.receivedAt) }}</p>
        </div>
        <UButton v-if="canEnter" size="xs" variant="soft" icon="i-lucide-pencil-line" :label="t('laboratory.protocols.start')" @click="openStart(s)" />
      </li>
      <li v-for="p in items" :key="p.id">
        <button type="button" class="flex w-full cursor-pointer flex-wrap items-center gap-3 py-2 text-left hover:bg-elevated/50" @click="openProtocol(p.id)">
          <span class="w-36 shrink-0 font-mono font-semibold">{{ p.protocolNumber ? `№ ${p.protocolNumber}` : p.sample.barcode }}</span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm font-medium">{{ p.sample.name }} <span class="text-xs text-muted">{{ t(`laboratory.acts.kinds.${p.sample.kind}`) }}</span></span>
            <span class="block truncate text-xs text-muted">{{ p.sample.organization }} · № {{ p.sample.actNumber }} · {{ formatDateTime(p.updatedAt) }}</span>
          </span>
          <UBadge v-if="p.failed" color="error" variant="subtle" :label="t('laboratory.protocols.failed', { n: p.failed })" />
          <UBadge :color="statusColor[p.status]" variant="subtle" :label="t(`laboratory.reports.status.${p.status}`)" />
        </button>
      </li>
    </ul>
    <UPagination v-if="total > LIMIT" v-model:page="page" :total="total" :items-per-page="LIMIT" class="mt-3" />

    <TestProtocolEditor v-model:open="editorOpen" :protocol-id="editingId" @changed="load" />
    <UModal v-model:open="startOpen" :title="t('laboratory.protocols.start')" :description="sample ? `${sample.barcode} · ${sample.name}` : ''">
      <template #body>
        <USkeleton v-if="!sets" class="h-9" />
        <EmptyState v-else-if="!sets.length" icon="i-lucide-list-checks" :title="t('laboratory.requirements.noneForKind')" :description="t('laboratory.requirements.noneForKindHint')" compact />
        <div v-else class="space-y-3">
          <UFormField :label="t('laboratory.requirements.set')" required>
            <USelect v-model="setId" :items="sets.map((s) => ({ value: s.id, label: s.name }))" class="w-full" />
          </UFormField>
          <ul v-if="chosen" class="divide-y divide-default text-sm">
            <li v-for="i in chosen.items" :key="i.testId" class="flex justify-between gap-3 py-1"><span>{{ i.testName }}</span><span class="text-muted">{{ requirementText(i) }} {{ i.unit ?? '' }}</span></li>
          </ul>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="startOpen = false" />
          <UButton icon="i-lucide-pencil-line" :loading="starting" :disabled="!setId" :label="t('laboratory.reports.enter')" @click="start" />
        </div>
      </template>
    </UModal>
  </PageSection>
</template>
