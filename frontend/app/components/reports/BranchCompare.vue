<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { BranchStat } from '~/types/api'
import { ApiError } from '~/utils/api-error'

/** Reports tab (head office): all branches side by side for the chosen period. */
const props = defineProps<{ dateFrom: string; dateTo: string }>()
const { t } = useI18n()
const api = useApi()
const charts = useReportCharts()

const rows = ref<BranchStat[]>([])
const loading = ref(false)
const error = ref<ApiError | null>(null)
async function load() {
  loading.value = true
  error.value = null
  try {
    rows.value = await api.get<BranchStat[]>('/reports/branches', { dateFrom: props.dateFrom, dateTo: props.dateTo })
  } catch (e) {
    error.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
  } finally {
    loading.value = false
  }
}
watch(() => [props.dateFrom, props.dateTo], () => void load(), { immediate: true })

const option = computed(() => charts.horizontalBar(rows.value.map((r) => ({ name: r.name, value: r.revenue.total })), t('reports.amount'), true))
const columns = computed<TableColumn<BranchStat>[]>(() => [
  { accessorKey: 'name', header: t('branches.branch') },
  { id: 'total', header: t('reports.totalRevenue') },
  { id: 'cash', header: t('enums.paymentMethod.CASH') },
  { id: 'card', header: t('enums.paymentMethod.CARD') },
  { id: 'debt', header: t('reports.debt') },
  { accessorKey: 'newPatients', header: t('branches.newPatients') },
  { accessorKey: 'visitsCompleted', header: t('branches.visitsCompleted') },
])
</script>

<template>
  <ErrorState v-if="error" :error="error" @retry="load" />
  <div v-else class="space-y-6">
    <ChartCard :title="t('branches.revenueByBranch')" :option="option" :loading="loading" :empty="!rows.length" height="320px" />
    <DataTable :data="rows" :columns="columns" :loading="loading" :paginate="false">
      <template #name-cell="{ row }">
        <span class="font-medium text-highlighted">{{ row.original.name }}</span>
        <UBadge v-if="!row.original.isActive" size="sm" color="neutral" variant="subtle" class="ml-2">{{ t('branches.closed') }}</UBadge>
      </template>
      <template #total-cell="{ row }"><MoneyText :value="row.original.revenue.total" class="font-medium" /></template>
      <template #cash-cell="{ row }"><MoneyText :value="row.original.revenue.cash" /></template>
      <template #card-cell="{ row }"><MoneyText :value="row.original.revenue.card" /></template>
      <template #debt-cell="{ row }"><MoneyText :value="row.original.revenue.debt" /></template>
    </DataTable>
  </div>
</template>
