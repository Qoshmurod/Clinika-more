<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { ImportResult, OrgContract, OrgContractUploadResult } from '~/types/api'

definePageMeta({ permissions: ['CONTRACTS_VIEW'], titleKey: 'nav.orgContracts' })
const { t } = useI18n()
const auth = useAuthStore()
const branches = useBranchStore()
const router = useRouter()
const { formatDate } = useDate()

const list = usePaginatedList<OrgContract, { active: string | undefined }>('/organization-contracts', { filters: { active: undefined } })
const sortHeader = useSortHeader(list)
const createOpen = ref(false)
const importResult = ref<ImportResult | null>(null)
const importOpen = ref(false)
const pendingId = ref<string | null>(null)

const activeOptions = computed(() => [
  { value: 'true', label: t('orgContracts.status.active') },
  { value: 'false', label: t('orgContracts.status.inactive') },
])

const branchColumn = useBranchColumn()
const columns = computed<TableColumn<OrgContract>[]>(() => [
  { accessorKey: 'contractNumber', header: sortHeader(t('orgContracts.number'), 'contractNumber') },
  { accessorKey: 'organization', header: sortHeader(t('orgContracts.organization'), 'organization') },
  ...branchColumn<OrgContract>(),
  { id: 'period', header: sortHeader(t('orgContracts.period'), 'endDate') },
  { accessorKey: 'clientsCount', header: t('orgContracts.clients') },
  { accessorKey: 'paymentsCount', header: t('orgContracts.payments') },
  { id: 'balance', header: t('orgContracts.balance.title') },
  { id: 'status', header: t('common.status') },
  { accessorKey: 'createdAt', header: sortHeader(t('common.createdAt'), 'createdAt') },
])

function onCreated(r: OrgContractUploadResult) {
  if (r.import) {
    // show the import result first; go to the detail page when the modal closes
    pendingId.value = r.contract.id
    importResult.value = r.import
    importOpen.value = true
  } else {
    void router.push(`/admin/org-contracts/${r.contract.id}`)
  }
}

watch(importOpen, (open) => {
  if (!open && pendingId.value) {
    const id = pendingId.value
    pendingId.value = null
    void router.push(`/admin/org-contracts/${id}`)
  }
})
const monthDocsOpen = ref(false)
</script>

<template>
  <AppPage :title="t('nav.orgContracts')" :description="t('orgContracts.subtitle')">
    <ListToolbar
      v-model:search="list.search.value"
      :search-placeholder="t('orgContracts.searchPlaceholder')"
      :active-filters="list.activeFilterCount.value"
      @reset="list.resetFilters"
    >
      <template #filters>
        <FilterSelect v-model="list.filters.active" :items="activeOptions" icon="i-lucide-circle-dot" />
      </template>
      <template #actions>
        <UButton v-if="!branches.isAll" color="neutral" variant="outline" icon="i-lucide-files" :label="t('contractDocs.monthTitle')" @click="monthDocsOpen = true" />
        <UButton v-if="auth.can('CONTRACTS_MANAGE')" icon="i-lucide-file-plus" :label="t('orgContracts.create')" @click="createOpen = true" />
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
      :empty-title="t('orgContracts.empty')"
      empty-icon="i-lucide-building-2"
      row-clickable
      @retry="list.refresh"
      @row-click="(c) => router.push(`/admin/org-contracts/${c.id}`)"
    >
      <template #contractNumber-cell="{ row }">
        <span class="font-mono text-xs font-semibold">{{ row.original.contractNumber }}</span>
        <UIcon v-if="row.original.hasFile" name="i-lucide-paperclip" class="ml-1 size-3.5 text-muted" :aria-label="t('orgContracts.file')" />
      </template>
      <template #organization-cell="{ row }">
        <span class="font-medium text-highlighted">{{ row.original.organization ?? '—' }}</span>
      </template>
      <template #period-cell="{ row }">
        <OrgContractPeriod :contract="row.original" />
      </template>
      <template #clientsCount-cell="{ row }">
        <span class="tabular">{{ row.original.clientsCount || t('orgContracts.openListShort') }}</span>
      </template>
      <template #paymentsCount-cell="{ row }"><span class="tabular">{{ row.original.paymentsCount }}</span></template>
      <template #balance-cell="{ row }"><OrgContractBalance :balance="row.original.balance" compact /></template>
      <template #status-cell="{ row }"><OrgContractStatusBadge :contract="row.original" /></template>
      <template #createdAt-cell="{ row }"><span class="tabular text-muted">{{ formatDate(row.original.createdAt) }}</span></template>
    </DataTable>
    <OrgContractFormModal v-model:open="createOpen" @created="onCreated" />
    <ImportResultModal v-model:open="importOpen" :result="importResult" />
    <MonthDocumentsModal v-model:open="monthDocsOpen" />
  </AppPage>
</template>
