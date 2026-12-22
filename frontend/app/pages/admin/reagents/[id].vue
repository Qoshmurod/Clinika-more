<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { Reagent, ReagentLot, ReagentMovement, ReagentMovementType } from '~/types/api'
import { ApiError } from '~/utils/api-error'
import { formatQty } from '~/utils/quantity'

definePageMeta({ permissions: ['REAGENTS_VIEW', 'REAGENTS_STOCK', 'REAGENTS_MANAGE'], branchRequired: true, titleKey: 'reagents.detail' })
const { t } = useI18n()
const { formatAmount } = useMoney()
const route = useRoute()
const api = useApi()
const auth = useAuthStore()
const { formatDateTime } = useDate()

const id = computed(() => String(route.params.id))
const reagent = ref<Reagent | null>(null)
const loading = ref(true)
const error = ref<ApiError | null>(null)
const lots = ref<ReagentLot[]>([])
const lotColor = { 0: 'neutral', 1: 'warning', 2: 'error' } as const
const canManage = computed(() => auth.can('REAGENTS_MANAGE'))
const canMove = computed(() => auth.can('REAGENTS_STOCK', 'REAGENTS_MANAGE'))

async function load() {
  loading.value = true
  error.value = null
  try {
    ;[reagent.value, lots.value] = await Promise.all([api.get<Reagent>(`/reagents/${id.value}`), api.get<ReagentLot[]>(`/reagents/${id.value}/lots`).catch(() => [])])
  } catch (e) {
    error.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
  } finally {
    loading.value = false
  }
}
onMounted(load)

const movements = usePaginatedList<ReagentMovement, { type: string | undefined }>(() => `/reagents/${id.value}/movements`, {
  syncRoute: false,
  filters: { type: undefined },
})
const typeOptions = computed(() => (['IN', 'OUT', 'ADJUST'] as const).map((v) => ({ value: v, label: t(`reagents.movement.type.${v}`) })))
const columns = computed<TableColumn<ReagentMovement>[]>(() => [
  { accessorKey: 'createdAt', header: t('reagents.movement.when') },
  { accessorKey: 'type', header: t('reagents.movement.kind') },
  { accessorKey: 'change', header: t('reagents.movement.change') },
  { accessorKey: 'balanceAfter', header: t('reagents.movement.balance') },
  { accessorKey: 'unitPrice', header: t('reagents.price.column') },
  { accessorKey: 'note', header: t('reagents.note') },
  { id: 'by', header: t('reagents.movement.by') },
])
const typeColor = { IN: 'success', OUT: 'warning', ADJUST: 'info' } as const

const editOpen = ref(false)
const moveOpen = ref(false)
const moveType = ref<ReagentMovementType>('IN')
function openMove(type: ReagentMovementType) {
  moveType.value = type
  moveOpen.value = true
}
function onSaved(r: Reagent) {
  reagent.value = r
  void movements.refresh()
  void api.get<ReagentLot[]>(`/reagents/${id.value}/lots`).then((l) => (lots.value = l)).catch(() => undefined)
}
</script>

<template>
  <AppPage :title="reagent ? reagent.name : t('reagents.detail')">
    <UButton to="/admin/reagents" color="neutral" variant="ghost" icon="i-lucide-arrow-left" :label="t('common.back')" class="-ml-2 mb-4" />
    <ErrorState v-if="error" :error="error" @retry="load" />
    <div v-else class="grid gap-6 xl:grid-cols-[340px_1fr]">
      <UCard>
        <div v-if="loading" class="space-y-3">
          <USkeleton v-for="i in 6" :key="i" class="h-6" />
        </div>
        <div v-else-if="reagent">
          <div class="flex items-start justify-between gap-2">
            <p class="text-lg font-semibold text-highlighted">{{ reagent.name }}</p>
            <ReagentLevelBadge :level="reagent.level" :is-active="reagent.isActive" />
          </div>
          <p class="mt-3 text-3xl font-bold tabular" :class="{ 'text-error': reagent.level === 2, 'text-warning': reagent.level === 1 }">
            {{ formatQty(reagent.quantity) }} <span class="text-base font-medium text-muted">{{ reagent.unit }}</span>
          </p>
          <div class="mt-4 divide-y divide-default">
            <InfoRow :label="t('reagents.minQuantity')" icon="i-lucide-gauge">
              {{ reagent.minQuantity ? `${formatQty(reagent.minQuantity)} ${reagent.unit}` : t('reagents.noMinimum') }}
            </InfoRow>
            <InfoRow :label="t('reagents.department')" :value="reagent.department?.name ?? null" icon="i-lucide-building-2" />
            <InfoRow :label="t('reagents.note')" :value="reagent.note" icon="i-lucide-sticky-note" />
            <InfoRow :label="t('reagents.createdBy')" :value="reagent.createdBy ? personName(reagent.createdBy) : null" icon="i-lucide-user" />
            <InfoRow :label="t('common.createdAt')" :value="formatDateTime(reagent.createdAt)" icon="i-lucide-clock" />
          </div>
          <div v-if="canMove && reagent.isActive" class="mt-5 grid grid-cols-2 gap-2">
            <UButton color="success" variant="soft" icon="i-lucide-plus" :label="t('reagents.in')" block @click="openMove('IN')" />
            <UButton color="warning" variant="soft" icon="i-lucide-minus" :label="t('reagents.out')" block :disabled="reagent.quantity <= 0" @click="openMove('OUT')" />
            <UButton color="neutral" variant="outline" icon="i-lucide-clipboard-check" :label="t('reagents.adjust')" block class="col-span-2" @click="openMove('ADJUST')" />
          </div>
          <UButton v-if="canManage" color="neutral" variant="outline" icon="i-lucide-pencil" :label="t('common.edit')" block class="mt-2" @click="editOpen = true" />
        </div>
      </UCard>
      <div class="min-w-0">
        <div v-if="lots.length" class="mb-6">
          <p class="mb-2 font-semibold text-highlighted">{{ t('reagents.lots.title') }}</p>
          <div class="overflow-x-auto rounded-md border border-default">
            <table class="w-full text-sm">
              <thead class="bg-elevated text-left text-xs text-muted">
                <tr>
                  <th class="px-3 py-2">{{ t('reagents.lots.lotNumber') }}</th>
                  <th class="px-3 py-2">{{ t('reagents.lots.expiresOn') }}</th>
                  <th class="px-3 py-2 text-right">{{ t('reagents.lots.received') }}</th>
                  <th class="px-3 py-2 text-right">{{ t('reagents.lots.remaining') }}</th>
                  <th class="px-3 py-2">{{ t('reagents.movement.when') }}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="l in lots" :key="l.id" :class="{ 'text-muted': l.remainingQty <= 0 }">
                  <td class="px-3 py-1.5">{{ l.lotNumber ?? '—' }}</td>
                  <td class="px-3 py-1.5">
                    <span class="tabular">{{ l.expiresOn }}</span>
                    <UBadge v-if="l.remainingQty > 0 && l.level" :color="lotColor[l.level]" variant="subtle" size="sm" class="ml-2">
                      {{ l.level === 2 ? t('reagents.lots.expired') : t('reagents.lots.daysLeft', { n: l.daysLeft }) }}
                    </UBadge>
                  </td>
                  <td class="px-3 py-1.5 text-right tabular">{{ formatQty(l.receivedQty) }}</td>
                  <td class="px-3 py-1.5 text-right tabular font-semibold">{{ formatQty(l.remainingQty) }}</td>
                  <td class="px-3 py-1.5 text-xs text-muted">{{ formatDateTime(l.createdAt) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="mt-1 text-xs text-muted">{{ t('reagents.lots.fefoHint') }}</p>
        </div>
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p class="font-semibold text-highlighted">{{ t('reagents.movement.history') }}</p>
          <FilterSelect v-model="movements.filters.type" :items="typeOptions" icon="i-lucide-arrow-left-right" />
        </div>
        <DataTable
          v-model:page="movements.page.value"
          v-model:limit="movements.limit.value"
          :data="movements.items.value"
          :columns="columns"
          :loading="movements.loading.value"
          :error="movements.error.value"
          :meta="movements.meta.value"
          :empty-title="t('reagents.movement.empty')"
          empty-icon="i-lucide-arrow-left-right"
          @retry="movements.refresh"
        >
          <template #createdAt-cell="{ row }"><span class="tabular text-muted">{{ formatDateTime(row.original.createdAt) }}</span></template>
          <template #type-cell="{ row }">
            <UBadge :color="typeColor[row.original.type]" variant="subtle">{{ t(`reagents.movement.type.${row.original.type}`) }}</UBadge>
          </template>
          <template #change-cell="{ row }">
            <span class="tabular font-semibold" :class="row.original.change > 0 ? 'text-success' : 'text-warning'">
              {{ row.original.change > 0 ? '+' : '' }}{{ formatQty(row.original.change) }}
            </span>
          </template>
          <template #balanceAfter-cell="{ row }"><span class="tabular">{{ formatQty(row.original.balanceAfter) }}</span></template>
          <template #unitPrice-cell="{ row }"><span class="tabular text-sm">{{ row.original.unitPrice != null ? formatAmount(row.original.unitPrice) : '—' }}</span></template>
          <template #note-cell="{ row }"><span class="text-sm">{{ row.original.note ?? '—' }}</span></template>
          <template #by-cell="{ row }"><span class="text-sm text-muted">{{ row.original.createdBy ? personName(row.original.createdBy) : '—' }}</span></template>
        </DataTable>
      </div>
    </div>
    <ReagentFormModal v-model:open="editOpen" :reagent="reagent" @saved="onSaved" />
    <ReagentMovementModal v-model:open="moveOpen" :reagent="reagent" :type="moveType" @saved="onSaved" />
  </AppPage>
</template>
