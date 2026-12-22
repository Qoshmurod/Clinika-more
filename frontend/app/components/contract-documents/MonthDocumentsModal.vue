<script setup lang="ts">
/** Every contract's figures for a month, and one PDF with the acts / invoices / registers / reconciliations of all of them. */
const open = defineModel<boolean>('open', { default: false })
const { t } = useI18n()
const api = useApi()
const { isoDate } = useDate()
const { format } = useMoney()
interface Row { contract: { id: string; contractNumber: string; organization: string }; servicesTotal: number; paid: number; closing: number; paymentsCount: number }
const lastMonth = () => {
  const d = new Date(`${isoDate().slice(0, 7)}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() - 1)
  return d.toISOString().slice(0, 7)
}
const month = ref(lastMonth())
const rows = ref<Row[]>([])
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    rows.value = await api.get<Row[]>('/organization-contracts/documents/month', { month: month.value })
  } finally {
    loading.value = false
  }
}
watch(open, (o) => o && load())
watch(month, load)
const pdf = (kind: string) => api.openBlob(`/organization-contracts/documents/month/${kind}`, { month: month.value })
</script>

<template>
  <UModal v-model:open="open" :title="t('contractDocs.monthTitle')" :description="t('contractDocs.monthHint')" :ui="{ content: 'sm:max-w-3xl' }">
    <template #body>
      <div class="space-y-3">
        <div class="flex flex-wrap items-center gap-2">
          <UInput v-model="month" type="month" />
          <UButton size="sm" icon="i-lucide-file-check" :label="t('contractDocs.kind.act')" @click="pdf('act')" />
          <UButton size="sm" icon="i-lucide-file-spreadsheet" :label="t('contractDocs.kind.invoice')" @click="pdf('invoice')" />
          <UButton size="sm" color="neutral" variant="outline" :label="t('contractDocs.kind.register')" @click="pdf('register')" />
          <UButton size="sm" color="neutral" variant="outline" :label="t('contractDocs.kind.reconciliation')" @click="pdf('reconciliation')" />
        </div>
        <div v-if="loading" class="space-y-2"><USkeleton v-for="i in 3" :key="i" class="h-8" /></div>
        <EmptyState v-else-if="!rows.length" icon="i-lucide-file-x" :title="t('contractDocs.noContracts')" compact />
        <table v-else class="w-full text-sm">
          <thead class="text-left text-xs text-muted">
            <tr>
              <th class="py-1 pr-2">{{ t('contractDocs.contract') }}</th>
              <th class="py-1 pr-2 text-right">{{ t('contractDocs.servicesTotal') }}</th>
              <th class="py-1 pr-2 text-right">{{ t('contractDocs.paid') }}</th>
              <th class="py-1 text-right">{{ t('contractDocs.closing') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr v-for="r in rows" :key="r.contract.id">
              <td class="py-1.5 pr-2">{{ r.contract.organization }} <span class="text-xs text-muted">№ {{ r.contract.contractNumber }}</span></td>
              <td class="py-1.5 pr-2 text-right tabular">{{ format(r.servicesTotal, false) }}</td>
              <td class="py-1.5 pr-2 text-right tabular">{{ format(r.paid, false) }}</td>
              <td class="py-1.5 text-right tabular font-semibold" :class="{ 'text-error': r.closing > 0 }">{{ format(r.closing, false) }}</td>
            </tr>
          </tbody>
        </table>
        <p class="text-xs text-muted">{{ t('contractDocs.printNote') }}</p>
      </div>
    </template>
  </UModal>
</template>
