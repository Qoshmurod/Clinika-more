<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { PatientContract, PatientContractListItem } from '~/types/api'
import { PATIENT_CONTRACT_STATUSES } from '~/types/api'

const props = defineProps<{ basePath: string }>()
const { t } = useI18n()
const auth = useAuthStore()
const labels = useLabels()
const { formatDate } = useDate()
const router = useRouter()
const realtime = useRealtime()

const list = usePaginatedList<PatientContractListItem, { status: string | undefined; paymentStatus: string | undefined }>('/patient-contracts', {
  filters: { status: undefined, paymentStatus: undefined },
})
const sortHeader = useSortHeader(list)
const createOpen = ref(false)
realtime.on('payment:updated', () => void list.refresh())

const ALL = 'ALL'
const statusTabs = computed(() => [
  { label: t('common.all'), value: ALL },
  ...PATIENT_CONTRACT_STATUSES.map((s) => ({ label: labels.contractStatus(s), value: s })),
])
const statusTab = computed({
  get: () => list.filters.status ?? ALL,
  set: (v: string | number) => {
    list.filters.status = v === ALL ? undefined : String(v)
  },
})

const branchColumn = useBranchColumn()
const columns = computed<TableColumn<PatientContractListItem>[]>(() => [
  { accessorKey: 'contractNumber', header: sortHeader(t('contracts.number'), 'contractNumber') },
  { id: 'patient', header: t('contracts.patient') },
  ...branchColumn<PatientContractListItem>(),
  { id: 'units', header: t('contracts.used') },
  { accessorKey: 'totalAmount', header: sortHeader(t('common.total'), 'totalAmount') },
  { accessorKey: 'paidAmount', header: t('payments.paid') },
  { accessorKey: 'paymentStatus', header: t('contracts.paymentStatus') },
  { accessorKey: 'status', header: t('common.status') },
  { accessorKey: 'createdAt', header: sortHeader(t('common.date'), 'createdAt') },
])

function openContract(id: string) {
  void router.push(`${props.basePath}/${id}`)
}
</script>

<template>
  <div>
    <UTabs v-model="statusTab" :items="statusTabs" :content="false" variant="link" class="mb-4" />
    <ListToolbar
      v-model:search="list.search.value"
      :search-placeholder="t('contracts.searchPlaceholder')"
      :active-filters="list.activeFilterCount.value"
      @reset="list.resetFilters"
    >
      <template #filters>
        <FilterSelect v-model="list.filters.paymentStatus" :items="labels.contractPaymentStatusOptions.value" icon="i-lucide-wallet" />
      </template>
      <template #actions>
        <UButton v-if="auth.can('PAYMENTS_CREATE')" icon="i-lucide-file-plus" :label="t('contracts.create')" @click="createOpen = true" />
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
      :empty-title="t('contracts.empty')"
      empty-icon="i-lucide-file-signature"
      row-clickable
      @retry="list.refresh"
      @row-click="(c) => openContract(c.id)"
    >
      <template #contractNumber-cell="{ row }">
        <span class="font-mono text-xs font-semibold">{{ row.original.contractNumber }}</span>
      </template>
      <template #patient-cell="{ row }">
        <p class="font-medium text-highlighted">{{ personName(row.original.patient) }}</p>
        <p class="text-xs text-muted">{{ row.original.patient.patientCode }} · {{ row.original.patient.phone }}</p>
      </template>
      <template #units-cell="{ row }">
        <div class="w-28">
          <UProgress :model-value="row.original.usedUnits" :max="Math.max(1, row.original.totalUnits)" size="sm" />
          <p class="mt-1 text-xs tabular text-muted">{{ row.original.usedUnits }}/{{ row.original.totalUnits }}</p>
        </div>
      </template>
      <template #totalAmount-cell="{ row }"><MoneyText :value="row.original.totalAmount" class="font-medium" /></template>
      <template #paidAmount-cell="{ row }"><MoneyText :value="row.original.paidAmount" /></template>
      <template #paymentStatus-cell="{ row }"><StatusBadge kind="contractPayment" :value="row.original.paymentStatus" /></template>
      <template #status-cell="{ row }"><StatusBadge kind="contract" :value="row.original.status" /></template>
      <template #createdAt-cell="{ row }">
        <span class="tabular text-muted">{{ formatDate(row.original.createdAt) }}</span>
        <p v-if="row.original.validUntil" class="text-xs text-dimmed">{{ t('contracts.validUntilShort', { date: formatDate(row.original.validUntil) }) }}</p>
      </template>
    </DataTable>
    <ContractFormModal v-model:open="createOpen" @saved="(c: PatientContract) => openContract(c.id)" />
  </div>
</template>
