<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { ExpiringLot, Reagent, ReagentMovementType, ReagentSummary } from '~/types/api'
import { formatQty } from '~/utils/quantity'

definePageMeta({ permissions: ['REAGENTS_VIEW', 'REAGENTS_STOCK', 'REAGENTS_MANAGE'], branchRequired: true, titleKey: 'nav.reagents' })
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const router = useRouter()
const { formatDateTime } = useDate()
const { store, departmentOptions } = useLookupOptions()

const list = usePaginatedList<Reagent, { status: string | undefined; departmentId: string | undefined; active: string | undefined }>('/reagents', {
  filters: { status: undefined, departmentId: undefined, active: 'true' },
  sortBy: 'name',
  sortOrder: 'ASC',
})
const sortHeader = useSortHeader(list)
const canManage = computed(() => auth.can('REAGENTS_MANAGE'))
const canMove = computed(() => auth.can('REAGENTS_STOCK', 'REAGENTS_MANAGE'))

const summary = ref<ReagentSummary | null>(null)
const loadSummary = async () => (summary.value = await api.get<ReagentSummary>('/reagents/summary').catch(() => null))
const expiring = ref<ExpiringLot[]>([])
const expiringOpen = ref(false)
const loadExpiring = async () => (expiring.value = await api.get<ExpiringLot[]>('/reagents/expiring', { days: 30 }).catch(() => []))
const expiredCount = computed(() => expiring.value.filter((l) => l.level === 2).length)
onMounted(() => {
  void loadSummary()
  void loadExpiring()
  void store.loadDepartments().catch(() => undefined)
})

const statusOptions = computed(() => [
  { value: 'low', label: t('reagents.status.low') },
  { value: 'out', label: t('reagents.status.out') },
  { value: 'ok', label: t('reagents.status.ok') },
])
const activeOptions = computed(() => [
  { value: 'true', label: t('common.active') },
  { value: 'false', label: t('common.inactive') },
])
const showStatus = (status: 'low' | 'out') => {
  list.filters.status = list.filters.status === status ? undefined : status
}

const columns = computed<TableColumn<Reagent>[]>(() => [
  { accessorKey: 'name', header: sortHeader(t('reagents.name'), 'name') },
  { accessorKey: 'quantity', header: sortHeader(t('reagents.quantity'), 'quantity') },
  { accessorKey: 'minQuantity', header: t('reagents.minQuantity') },
  { id: 'status', header: t('common.status') },
  { accessorKey: 'nextExpiry', header: t('reagents.lots.nextExpiry') },
  { accessorKey: 'updatedAt', header: sortHeader(t('reagents.updatedAt'), 'updatedAt') },
  ...(canMove.value ? [{ id: 'actions', header: '' }] : []),
])

const formOpen = ref(false)
const moveOpen = ref(false)
const moveType = ref<ReagentMovementType>('IN')
const target = ref<Reagent | null>(null)
function openMove(r: Reagent, type: ReagentMovementType) {
  target.value = r
  moveType.value = type
  moveOpen.value = true
}
function onChanged() {
  void list.refresh()
  void loadSummary()
  void loadExpiring()
}
const { isoDate } = useDate()
const expiryTone = (d: string | null) => {
  if (!d) return 'text-muted'
  if (d < isoDate()) return 'font-semibold text-error'
  return (Date.parse(d) - Date.parse(isoDate())) / 86_400_000 <= 30 ? 'text-warning' : 'text-muted'
}
</script>

<template>
  <AppPage :title="t('nav.reagents')" :description="t('reagents.subtitle')">
    <div class="mb-4 grid gap-3 sm:grid-cols-3">
      <StatCard :label="t('reagents.summary.total')" :value="summary?.total ?? '—'" icon="i-lucide-flask-conical" :loading="!summary" />
      <button type="button" class="text-left" @click="showStatus('low')">
        <StatCard :label="t('reagents.summary.low')" :value="summary?.low ?? '—'" icon="i-lucide-triangle-alert" color="warning" :loading="!summary" />
      </button>
      <button type="button" class="text-left" @click="showStatus('out')">
        <StatCard :label="t('reagents.summary.out')" :value="summary?.out ?? '—'" icon="i-lucide-circle-x" color="error" :loading="!summary" />
      </button>
    </div>
    <UAlert
      v-if="expiring.length"
      class="mb-4"
      :color="expiredCount ? 'error' : 'warning'"
      variant="subtle"
      icon="i-lucide-calendar-clock"
      :title="t('reagents.lots.alertTitle', { n: expiring.length, expired: expiredCount })"
      :actions="[{ label: expiringOpen ? t('reagents.lots.hide') : t('reagents.lots.show'), color: 'neutral', variant: 'outline', size: 'xs', onClick: () => (expiringOpen = !expiringOpen) }]"
    >
      <template v-if="expiringOpen" #description>
        <ul class="mt-2 space-y-1 text-sm">
          <li v-for="l in expiring" :key="l.id" class="flex flex-wrap gap-x-2">
            <NuxtLink :to="`/admin/reagents/${l.reagent.id}`" class="font-medium underline">{{ l.reagent.name }}</NuxtLink>
            <span v-if="l.lotNumber" class="text-muted">{{ l.lotNumber }}</span>
            <span class="tabular">{{ formatQty(l.remainingQty) }} {{ l.reagent.unit }}</span>
            <span class="tabular" :class="l.level === 2 ? 'font-semibold text-error' : ''">{{ l.expiresOn }}</span>
          </li>
        </ul>
      </template>
    </UAlert>
    <ListToolbar v-model:search="list.search.value" :search-placeholder="t('reagents.searchPlaceholder')" :active-filters="list.activeFilterCount.value" @reset="list.resetFilters">
      <template #filters>
        <FilterSelect v-model="list.filters.status" :items="statusOptions" icon="i-lucide-gauge" />
        <FilterSelect v-model="list.filters.departmentId" :items="departmentOptions" icon="i-lucide-building-2" />
        <FilterSelect v-model="list.filters.active" :items="activeOptions" icon="i-lucide-toggle-left" />
      </template>
      <template #actions>
        <UButton v-if="canManage" icon="i-lucide-plus" :label="t('reagents.create')" @click="formOpen = true" />
      </template>
    </ListToolbar>
    <DataTable
      v-model:page="list.page.value"
      v-model:limit="list.limit.value"
      :data="list.items.value"
      :columns="columns"
      :loading="list.loading.value"
      :error="list.error.value"
      :meta="list.meta.value"
      :empty-title="t('reagents.empty')"
      empty-icon="i-lucide-flask-conical"
      row-clickable
      @retry="list.refresh"
      @row-click="(r) => router.push(`/admin/reagents/${r.id}`)"
    >
      <template #name-cell="{ row }">
        <p class="font-medium text-highlighted">{{ row.original.name }}</p>
        <p v-if="row.original.department" class="text-xs text-muted">{{ row.original.department.name }}</p>
      </template>
      <template #quantity-cell="{ row }">
        <span class="tabular font-semibold" :class="{ 'text-error': row.original.level === 2, 'text-warning': row.original.level === 1 }">
          {{ formatQty(row.original.quantity) }} {{ row.original.unit }}
        </span>
      </template>
      <template #minQuantity-cell="{ row }">
        <span class="tabular text-muted">{{ row.original.minQuantity ? `${formatQty(row.original.minQuantity)} ${row.original.unit}` : '—' }}</span>
      </template>
      <template #status-cell="{ row }"><ReagentLevelBadge :level="row.original.level" :is-active="row.original.isActive" /></template>
      <template #nextExpiry-cell="{ row }"><span class="tabular text-sm" :class="expiryTone(row.original.nextExpiry)">{{ row.original.nextExpiry ?? '—' }}</span></template>
      <template #updatedAt-cell="{ row }"><span class="tabular text-muted">{{ formatDateTime(row.original.updatedAt) }}</span></template>
      <template #actions-cell="{ row }">
        <div v-if="row.original.isActive" class="flex justify-end gap-1" @click.stop>
          <UButton size="sm" color="success" variant="soft" icon="i-lucide-plus" :label="t('reagents.in')" @click="openMove(row.original, 'IN')" />
          <UButton size="sm" color="warning" variant="soft" icon="i-lucide-minus" :label="t('reagents.out')" :disabled="row.original.quantity <= 0" @click="openMove(row.original, 'OUT')" />
        </div>
      </template>
    </DataTable>
    <ReagentFormModal v-model:open="formOpen" @saved="(r) => router.push(`/admin/reagents/${r.id}`)" />
    <ReagentMovementModal v-model:open="moveOpen" :reagent="target" :type="moveType" @saved="onChanged" />
  </AppPage>
</template>
