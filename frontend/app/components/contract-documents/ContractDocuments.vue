<script setup lang="ts">
/** One organization contract: its requisites, the money it paid, and the monthly act / invoice / register / reconciliation PDFs. */
const props = defineProps<{ contractId: string; canManage: boolean }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { confirm } = useConfirm()
const { isoDate, formatDate } = useDate()
const { format } = useMoney()

interface Settlement { id: string; paidOn: string; amount: number; documentNumber: string | null; note: string | null }
interface Statement { total: number; servicesTotal: number; refunded: number; paymentsCount: number; patientsCount: number; lines: { serviceName: string; quantity: number; amount: number }[] }

const lastMonth = () => {
  const d = new Date(`${isoDate().slice(0, 7)}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() - 1)
  return d.toISOString().slice(0, 7)
}
const month = ref(lastMonth())
const statement = ref<Statement | null>(null)
const settlements = ref<Settlement[]>([])
const req = reactive({ taxId: '', address: '', bankName: '', bankAccount: '', bankMfo: '', directorName: '', accountantName: '' })
const saving = ref(false)

async function loadStatement() {
  statement.value = await api.get<Statement>(`/organization-contracts/${props.contractId}/statement`, { month: month.value }).catch(() => null)
}
async function load() {
  const [r, s] = await Promise.all([
    api.get<{ requisites: Record<string, string | null> | null }>(`/organization-contracts/${props.contractId}/requisites`),
    api.get<Settlement[]>(`/organization-contracts/${props.contractId}/settlements`),
  ])
  for (const k of Object.keys(req) as (keyof typeof req)[]) req[k] = r.requisites?.[k] ?? ''
  settlements.value = s
  await loadStatement()
}
onMounted(load)
watch(month, loadStatement)

async function saveRequisites() {
  saving.value = true
  try {
    await api.put(`/organization-contracts/${props.contractId}/requisites`, Object.fromEntries(Object.entries(req).map(([k, v]) => [k, v.trim() || null])))
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
  } finally {
    saving.value = false
  }
}

const pay = reactive({ paidOn: isoDate(), amount: '', documentNumber: '', note: '' })
async function addSettlement() {
  if (!(Number(pay.amount) > 0)) return
  saving.value = true
  try {
    await api.post(`/organization-contracts/${props.contractId}/settlements`, { paidOn: pay.paidOn, amount: Number(pay.amount), documentNumber: pay.documentNumber.trim() || null, note: pay.note.trim() || null })
    Object.assign(pay, { amount: '', documentNumber: '', note: '' })
    settlements.value = await api.get<Settlement[]>(`/organization-contracts/${props.contractId}/settlements`)
  } finally {
    saving.value = false
  }
}
async function removeSettlement(s: Settlement) {
  const r = await confirm({ title: t('contractDocs.removePayment', { amount: format(s.amount), date: formatDate(s.paidOn) }), color: 'error', confirmLabel: t('labControl.remove') })
  if (!r.confirmed) return
  await api.del(`/organization-contracts/${props.contractId}/settlements/${s.id}`)
  settlements.value = settlements.value.filter((x) => x.id !== s.id)
}

const recon = reactive({ dateFrom: '', dateTo: '' })
function open(kind: 'act' | 'invoice' | 'register' | 'reconciliation') {
  const q = kind === 'reconciliation' && recon.dateFrom && recon.dateTo ? { dateFrom: recon.dateFrom, dateTo: recon.dateTo, month: month.value } : { month: month.value }
  return api.openBlob(`/organization-contracts/${props.contractId}/documents/${kind}`, q)
}
</script>

<template>
  <div class="space-y-4">
    <PageSection :title="t('contractDocs.monthDocs')" icon="i-lucide-file-text">
      <template #actions><UInput v-model="month" type="month" size="sm" /></template>
      <div v-if="statement" class="mb-3 grid gap-3 sm:grid-cols-3">
        <StatCard :label="t('contractDocs.servicesTotal')" :value="format(statement.total)" icon="i-lucide-receipt" />
        <StatCard :label="t('contractDocs.patients')" :value="statement.patientsCount" icon="i-lucide-users" color="info" />
        <StatCard :label="t('contractDocs.visits')" :value="statement.paymentsCount" icon="i-lucide-clipboard-list" color="neutral" />
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton icon="i-lucide-file-check" :label="t('contractDocs.kind.act')" @click="open('act')" />
        <UButton icon="i-lucide-file-spreadsheet" :label="t('contractDocs.kind.invoice')" @click="open('invoice')" />
        <UButton color="neutral" variant="outline" icon="i-lucide-list" :label="t('contractDocs.kind.register')" @click="open('register')" />
      </div>
      <div class="mt-4 flex flex-wrap items-end gap-2 border-t border-default pt-3">
        <UFormField :label="t('labControl.from')"><UInput v-model="recon.dateFrom" type="date" /></UFormField>
        <UFormField :label="t('labControl.to')"><UInput v-model="recon.dateTo" type="date" /></UFormField>
        <UButton color="neutral" variant="outline" icon="i-lucide-scale" :label="t('contractDocs.kind.reconciliation')" @click="open('reconciliation')" />
        <p class="w-full text-xs text-muted">{{ t('contractDocs.reconHint') }}</p>
      </div>
    </PageSection>

    <PageSection :title="t('contractDocs.payments')" :description="t('contractDocs.paymentsHint')" icon="i-lucide-banknote">
      <div v-if="props.canManage" class="mb-3 flex flex-wrap items-end gap-2">
        <UFormField :label="t('contractDocs.paidOn')"><UInput v-model="pay.paidOn" type="date" :max="isoDate()" /></UFormField>
        <UFormField :label="t('contractDocs.amount')"><UInput v-model="pay.amount" type="number" min="0" class="w-40" /></UFormField>
        <UFormField :label="t('contractDocs.documentNumber')"><UInput v-model="pay.documentNumber" class="w-36" /></UFormField>
        <UFormField :label="t('labControl.note')" class="min-w-40 flex-1"><UInput v-model="pay.note" class="w-full" /></UFormField>
        <UButton icon="i-lucide-plus" :loading="saving" :label="t('contractDocs.addPayment')" @click="addSettlement" />
      </div>
      <EmptyState v-if="!settlements.length" icon="i-lucide-banknote" :title="t('contractDocs.noPayments')" compact />
      <ul v-else class="divide-y divide-default">
        <li v-for="s in settlements" :key="s.id" class="flex items-center gap-3 py-2 text-sm">
          <span class="w-24 tabular">{{ formatDate(s.paidOn) }}</span>
          <span class="w-36 tabular font-semibold">{{ format(s.amount) }}</span>
          <span class="min-w-0 flex-1 truncate text-muted">{{ [s.documentNumber && `№ ${s.documentNumber}`, s.note].filter(Boolean).join(' · ') }}</span>
          <UButton v-if="props.canManage" size="xs" color="error" variant="ghost" icon="i-lucide-x" :aria-label="t('labControl.remove')" @click="removeSettlement(s)" />
        </li>
      </ul>
    </PageSection>

    <PageSection :title="t('contractDocs.requisites')" :description="t('contractDocs.requisitesHint')" icon="i-lucide-landmark">
      <div class="grid gap-3 sm:grid-cols-2">
        <UFormField :label="t('contractDocs.taxId')"><UInput v-model="req.taxId" :disabled="!props.canManage" class="w-full" /></UFormField>
        <UFormField :label="t('contractDocs.address')"><UInput v-model="req.address" :disabled="!props.canManage" class="w-full" /></UFormField>
        <UFormField :label="t('contractDocs.bankName')"><UInput v-model="req.bankName" :disabled="!props.canManage" class="w-full" /></UFormField>
        <UFormField :label="t('contractDocs.bankAccount')"><UInput v-model="req.bankAccount" :disabled="!props.canManage" class="w-full" /></UFormField>
        <UFormField :label="t('contractDocs.bankMfo')"><UInput v-model="req.bankMfo" :disabled="!props.canManage" class="w-full" /></UFormField>
        <UFormField :label="t('contractDocs.directorName')"><UInput v-model="req.directorName" :disabled="!props.canManage" class="w-full" /></UFormField>
        <UFormField :label="t('contractDocs.accountantName')"><UInput v-model="req.accountantName" :disabled="!props.canManage" class="w-full" /></UFormField>
      </div>
      <div v-if="props.canManage" class="mt-3 flex justify-end"><UButton icon="i-lucide-save" :loading="saving" :label="t('common.save')" @click="saveRequisites" /></div>
    </PageSection>
  </div>
</template>
