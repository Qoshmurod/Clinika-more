<script setup lang="ts">
import type { HygieneGroupListItem } from '~/types/hygiene'

/** Groups of hygiene training: list, new group, open one. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const { formatDate } = useDate()

const LIMIT = 50
const STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED'] as const
const statusColor = { DRAFT: 'neutral', SUBMITTED: 'warning', APPROVED: 'success' } as const
const canManage = computed(() => auth.can('HYGIENE_TRAINING_MANAGE'))
const filter = reactive({ status: 'ALL', search: '' })
const statusItems = computed(() => [{ value: 'ALL', label: t('common.all') }, ...STATUSES.map((value) => ({ value, label: t(`laboratory.reports.status.${value}`) }))])
const page = ref(1)
const total = ref(0)
const items = ref<HygieneGroupListItem[]>([])
const loading = ref(false)

let request = 0
async function load() {
  const current = ++request
  loading.value = true
  try {
    const res = await api.list<HygieneGroupListItem>('/hygiene-training/groups', {
      status: filter.status === 'ALL' ? undefined : filter.status,
      search: filter.search || undefined,
      page: page.value,
      limit: LIMIT,
    })
    if (current !== request) return
    items.value = res.data
    total.value = res.meta?.total ?? res.data.length
  } finally {
    if (current === request) loading.value = false
  }
}
onMounted(load)
watch(page, load)
watchDebounced(filter, () => {
  if (page.value === 1) void load()
  else page.value = 1
}, { debounce: 300 })

const editorOpen = ref(false)
const editingId = ref<string | null>(null)
function openGroup(id: string | null) {
  editingId.value = id
  editorOpen.value = true
}
</script>

<template>
  <PageSection :title="t('hygiene.tabs.groups')" icon="i-lucide-users">
    <template #actions>
      <UInput v-model="filter.search" size="sm" icon="i-lucide-search" :placeholder="t('hygiene.groups.search')" />
      <USelect v-model="filter.status" size="sm" :items="statusItems" icon="i-lucide-filter" class="min-w-40" />
      <UButton v-if="canManage" size="sm" icon="i-lucide-plus" :label="t('hygiene.groups.create')" @click="openGroup(null)" />
    </template>
    <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-10" /></div>
    <EmptyState v-else-if="!items.length" icon="i-lucide-users" :title="t('hygiene.groups.empty')" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="g in items" :key="g.id">
        <button type="button" class="flex w-full cursor-pointer flex-wrap items-center gap-3 py-2 text-left hover:bg-elevated/50" @click="openGroup(g.id)">
          <span class="w-28 shrink-0 font-mono font-semibold">{{ g.groupNumber }}</span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm font-medium">{{ g.programName }}</span>
            <span class="block truncate text-xs text-muted">{{ g.organization ?? t('hygiene.groups.individuals') }} · {{ formatDate(g.startsOn) }}</span>
          </span>
          <span class="text-xs text-muted">{{ t('hygiene.groups.passedOf', { passed: g.passed, total: g.participants }) }}</span>
          <UBadge :color="statusColor[g.status]" variant="subtle" :label="t(`laboratory.reports.status.${g.status}`)" />
        </button>
      </li>
    </ul>
    <UPagination v-if="total > LIMIT" v-model:page="page" :total="total" :items-per-page="LIMIT" class="mt-3" />
    <HygieneGroupEditor v-model:open="editorOpen" :group-id="editingId" @changed="load" />
  </PageSection>
</template>
