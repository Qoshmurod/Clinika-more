<script setup lang="ts">
import type { SamplingActListItem } from '~/types/lab'

/** Sampling acts of organizations: list with the state of their samples, act and label printing, registration. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const { isoDate, startOfMonth, formatDateTime } = useDate()

const canManage = computed(() => auth.can('SAMPLES_MANAGE'))
const filter = reactive({ dateFrom: startOfMonth(), dateTo: isoDate(), search: '' })
const LIMIT = 50
const page = ref(1)
const total = ref(0)
const items = ref<SamplingActListItem[]>([])
const loading = ref(false)
const createOpen = ref(false)

let request = 0
async function load() {
  const current = ++request
  loading.value = true
  try {
    const res = await api.list<SamplingActListItem>('/sampling-acts', { ...filter, page: page.value, limit: LIMIT })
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

const STATUSES = ['RECEIVED', 'IN_ANALYSIS', 'READY', 'REJECTED'] as const
const statusColor = { RECEIVED: 'info', IN_ANALYSIS: 'warning', READY: 'success', REJECTED: 'error' } as const
</script>

<template>
  <PageSection :title="t('laboratory.acts.title')" icon="i-lucide-clipboard-pen">
    <template #actions>
      <UInput v-model="filter.search" size="sm" icon="i-lucide-search" :placeholder="t('laboratory.acts.search')" />
      <UInput v-model="filter.dateFrom" type="date" size="sm" />
      <UInput v-model="filter.dateTo" type="date" size="sm" />
      <UButton v-if="canManage" size="sm" icon="i-lucide-plus" :label="t('laboratory.acts.create')" @click="createOpen = true" />
    </template>
    <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-10" /></div>
    <EmptyState v-else-if="!items.length" icon="i-lucide-clipboard-pen" :title="t('laboratory.acts.empty')" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="a in items" :key="a.id" class="flex flex-wrap items-center gap-3 py-2">
        <span class="w-28 shrink-0 font-mono font-semibold">{{ a.actNumber }}</span>
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium">{{ a.organization }}</p>
          <p class="truncate text-xs text-muted">{{ a.objectName }} · {{ formatDateTime(a.deliveredAt) }}</p>
        </div>
        <div class="flex flex-wrap gap-1">
          <template v-for="s in STATUSES" :key="s">
            <UBadge v-if="a.samples[s]" :color="statusColor[s]" variant="subtle" :label="`${t(`laboratory.samples.status.${s}`)}: ${a.samples[s]}`" />
          </template>
        </div>
        <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-file-text" :label="t('laboratory.acts.pdf')" @click="api.openBlob(`/sampling-acts/${a.id}/pdf`)" />
      </li>
    </ul>
    <UPagination v-if="total > LIMIT" v-model:page="page" :total="total" :items-per-page="LIMIT" class="mt-3" />
    <SamplingActModal v-model:open="createOpen" @created="load" />
  </PageSection>
</template>
