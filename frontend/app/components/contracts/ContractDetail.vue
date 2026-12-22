<script setup lang="ts">
import type { ContractUseResult, PatientContract } from '~/types/api'
import { ApiError } from '~/utils/api-error'

const props = defineProps<{ id: string; backTo: string; patientBasePath: string }>()
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const labels = useLabels()
const realtime = useRealtime()
const pdf = useContractPdf()
const { confirm } = useConfirm()
const { format } = useMoney()
const { formatDate, formatDateTime } = useDate()

const contract = ref<PatientContract | null>(null)
const loading = ref(true)
const error = ref<ApiError | null>(null)
const busy = ref(false)
const editOpen = ref(false)
const activateOpen = ref(false)
const payOpen = ref(false)
const payMode = ref<'pay' | 'refund'>('pay')
const useOpen = ref(false)

async function load() {
  error.value = null
  try {
    contract.value = await api.get<PatientContract>(`/patient-contracts/${props.id}`)
  } catch (e) {
    error.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
  } finally {
    loading.value = false
  }
}
onMounted(load)
realtime.on('payment:updated', (e) => {
  if (e.id === contract.value?.payment?.id) void load()
})
realtime.on('queue:updated', (e) => {
  if (contract.value?.tickets.some((tk) => tk.id === e.ticketId)) void load()
})

const can = computed(() => {
  const c = contract.value
  // The API refuses changes of a contract that also has services of other departments
  const whole = !c?.scopedPartial
  const admin = whole && auth.can('PAYMENTS_EDIT')
  const manage = whole && auth.can('PAYMENTS_CREATE')
  return {
    edit: manage && c?.status === 'DRAFT',
    activate: manage && c?.status === 'DRAFT',
    pay: manage && !!c && (c.status === 'ACTIVE' || c.status === 'CANCELLED') && c.summary.remaining > 0 && !!c.payment,
    use: manage && c?.status === 'ACTIVE',
    cancel: (manage && c?.status === 'DRAFT') || (c?.status === 'ACTIVE' && admin),
    refund: !!c && c.status === 'CANCELLED' && admin && c.summary.refundable > 0,
  }
})
const usedUnits = computed(() => contract.value?.items.reduce((sum, i) => sum + i.usedQuantity, 0) ?? 0)
const totalUnits = computed(() => contract.value?.items.reduce((sum, i) => sum + i.quantity, 0) ?? 0)

function openPay(mode: 'pay' | 'refund') {
  payMode.value = mode
  payOpen.value = true
}

function onSaved(c: PatientContract) {
  contract.value = c
}

function onIssued(r: ContractUseResult) {
  contract.value = r.contract
}

async function cancel() {
  const c = contract.value
  if (!c) return
  const r = await confirm({
    title: t('contracts.cancelTitle'),
    description: c.status === 'DRAFT' ? t('contracts.cancelDraftDescription') : t('contracts.cancelDescription'),
    confirmLabel: t('contracts.cancel'),
    color: 'error',
    icon: 'i-lucide-ban',
    inputLabel: t('common.reason'),
    inputRequired: true,
    inputMinLength: 1,
    inputMaxLength: 500,
  })
  if (!r.confirmed) return
  busy.value = true
  try {
    contract.value = await api.post<PatientContract>(`/patient-contracts/${c.id}/cancel`, { reason: r.value })
    toast.add({ title: t('toast.contractCancelled'), color: 'success', icon: 'i-lucide-check' })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div>
    <UButton :to="props.backTo" color="neutral" variant="ghost" icon="i-lucide-arrow-left" :label="t('common.back')" class="-ml-2 mb-4" />
    <ErrorState v-if="error" :error="error" @retry="load" />
    <div v-else-if="loading || !contract" class="space-y-4">
      <USkeleton class="h-28 rounded-xl" />
      <USkeleton class="h-72 rounded-xl" />
    </div>
    <div v-else class="space-y-6">
      <UCard>
        <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div class="min-w-0 space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-mono text-2xl font-bold text-highlighted">{{ contract.contractNumber }}</h2>
              <StatusBadge kind="contract" :value="contract.status" size="lg" />
              <StatusBadge kind="contractPayment" :value="contract.paymentStatus" size="lg" />
              <UBadge v-if="contract.scopedPartial" color="warning" variant="soft">{{ t('payments.partialScope') }}</UBadge>
            </div>
            <ULink :to="`${props.patientBasePath}/${contract.patient.id}`" class="font-medium">{{ personName(contract.patient, true) }}</ULink>
            <p class="text-sm text-muted">{{ contract.patient.patientCode }} · {{ contract.patient.phone }}</p>
            <p v-if="contract.status === 'DRAFT'" class="text-sm text-warning">{{ t('contracts.draftHint') }}</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <UButton v-if="can.use" icon="i-lucide-ticket" :label="t('contracts.use')" @click="useOpen = true" />
            <UButton v-if="can.pay" color="success" icon="i-lucide-banknote" :label="t('contracts.pay')" @click="openPay('pay')" />
            <UButton v-if="can.activate" color="success" icon="i-lucide-badge-check" :label="t('contracts.activate')" @click="activateOpen = true" />
            <UButton v-if="can.edit" color="neutral" variant="outline" icon="i-lucide-pencil" :label="t('common.edit')" @click="editOpen = true" />
            <UButton v-if="!contract.scopedPartial" color="neutral" variant="outline" icon="i-lucide-download" :loading="pdf.busy.value" :label="t('contracts.pdf')" @click="pdf.download(contract.id, contract.contractNumber)" />
            <UButton v-if="!contract.scopedPartial" color="neutral" variant="outline" icon="i-lucide-printer" :loading="pdf.busy.value" :label="t('contracts.print')" @click="pdf.print(contract.id)" />
            <UButton v-if="can.refund" color="warning" variant="soft" icon="i-lucide-undo-2" :label="t('contracts.refund')" @click="openPay('refund')" />
            <UButton v-if="can.cancel" color="error" variant="ghost" icon="i-lucide-ban" :loading="busy" :label="t('contracts.cancel')" @click="cancel" />
          </div>
        </div>
      </UCard>

      <div class="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div class="min-w-0 space-y-6">
          <PageSection :title="t('contracts.diagnosis')" icon="i-lucide-stethoscope">
            <p class="whitespace-pre-line text-sm">{{ contract.diagnosis }}</p>
          </PageSection>

          <PageSection :title="t('contracts.items')" :description="t('contracts.unitsUsed', { used: usedUnits, total: totalUnits })" icon="i-lucide-clipboard-list">
            <ul class="divide-y divide-default">
              <li v-for="item in contract.items" :key="item.id" class="grid gap-2 py-3 sm:grid-cols-[1fr_170px_150px] sm:items-center">
                <div class="min-w-0">
                  <p class="truncate font-medium text-highlighted">{{ item.serviceName }}</p>
                  <p class="text-xs text-muted">
                    {{ item.serviceCode }}<template v-if="item.doctor"> · {{ item.doctor.name }} · {{ t('queues.roomShort', { room: item.doctor.roomNumber }) }}</template>
                  </p>
                </div>
                <div>
                  <UProgress :model-value="item.usedQuantity" :max="item.quantity" size="sm" :color="item.remainingQuantity ? 'primary' : 'success'" />
                  <p class="mt-1 text-xs tabular text-muted">{{ t('contracts.usedOf', { used: item.usedQuantity, total: item.quantity }) }}</p>
                </div>
                <div class="text-right text-sm">
                  <MoneyText :value="item.amount" class="font-semibold" />
                  <p class="text-xs text-muted">
                    {{ item.quantity }} × {{ format(item.price) }}
                    <span v-if="item.price < item.catalogPrice" class="text-success">(−{{ Math.round((1 - item.price / item.catalogPrice) * 100) }}%)</span>
                  </p>
                </div>
              </li>
            </ul>
          </PageSection>

          <PageSection v-if="contract.tickets.length" :title="t('contracts.tickets')" icon="i-lucide-list-ordered">
            <div class="flex flex-wrap gap-2">
              <div v-for="tk in contract.tickets" :key="tk.id" class="flex items-center gap-3 rounded-lg border border-default px-3 py-2">
                <span class="font-mono text-lg font-bold">{{ tk.ticketNumber }}</span>
                <div class="text-xs text-muted">
                  <p>{{ formatDate(tk.queueDate) }}</p>
                  <p>{{ tk.services.map((s) => s.name).join(', ') }}</p>
                </div>
                <StatusBadge kind="queue" :value="tk.status" size="sm" />
              </div>
            </div>
          </PageSection>

          <PageSection v-if="contract.payment?.transactions?.length" :title="t('contracts.payments')" icon="i-lucide-wallet">
            <ul class="space-y-2">
              <li v-for="tx in contract.payment.transactions" :key="tx.id" class="flex items-center justify-between gap-3 rounded-lg border border-default px-3 py-2 text-sm">
                <div class="min-w-0">
                  <p class="font-medium">
                    {{ tx.type === 'REFUND' ? t('payments.refund') : tx.method === 'CONTRACT' ? t('contracts.transfer') : labels.paymentMethod(tx.method) }}
                  </p>
                  <p class="text-xs text-muted">{{ formatDateTime(tx.createdAt) }} · {{ personName(tx.createdBy) }}<template v-if="tx.note"> · {{ tx.note }}</template></p>
                </div>
                <MoneyText :value="tx.type === 'REFUND' ? -tx.amount : tx.amount" :class="tx.type === 'REFUND' ? 'text-warning' : 'text-success'" class="font-semibold" />
              </li>
            </ul>
          </PageSection>
        </div>

        <aside class="space-y-6">
          <PageSection :title="t('contracts.money')" icon="i-lucide-calculator">
            <div class="divide-y divide-default">
              <InfoRow :label="t('common.total')"><MoneyText :value="contract.summary.billable" /></InfoRow>
              <InfoRow :label="t('contracts.netPaid')"><MoneyText :value="contract.summary.netPaid" class="text-success" /></InfoRow>
              <InfoRow :label="t('payments.remaining')">
                <MoneyText :value="contract.summary.remaining" :class="contract.summary.remaining > 0 ? 'text-warning' : ''" />
              </InfoRow>
              <InfoRow :label="t('contracts.consumed')"><MoneyText :value="contract.summary.consumed" /></InfoRow>
              <InfoRow :label="t('contracts.availableToUse')">
                <span v-if="contract.summary.availableToUse === null" class="text-info">{{ t('contracts.creditAllowed') }}</span>
                <MoneyText v-else :value="contract.summary.availableToUse" />
              </InfoRow>
              <InfoRow v-if="contract.summary.refundable > 0" :label="t('contracts.refundable')">
                <MoneyText :value="contract.summary.refundable" class="text-warning" />
              </InfoRow>
            </div>
          </PageSection>

          <PageSection :title="t('contracts.info')" icon="i-lucide-info">
            <div class="divide-y divide-default">
              <InfoRow :label="t('contracts.validUntil')" :value="contract.validUntil ? formatDate(contract.validUntil) : t('contracts.noExpiry')" />
              <InfoRow :label="t('contracts.allowCredit')" :value="contract.allowCredit ? t('contracts.creditAllowed') : t('contracts.creditNotAllowed')" />
              <InfoRow v-if="contract.payerContract" :label="t('contracts.payer')">
                {{ [contract.payerContract.organization, contract.payerContract.contractNumber].filter(Boolean).join(' · ') }}
              </InfoRow>
              <InfoRow :label="t('contracts.createdBy')" :value="personName(contract.createdBy)" />
              <InfoRow :label="t('common.createdAt')" :value="formatDateTime(contract.createdAt)" />
              <InfoRow v-if="contract.activatedAt" :label="t('contracts.activatedAt')" :value="formatDateTime(contract.activatedAt)" />
              <InfoRow v-if="contract.cancelledAt" :label="t('contracts.cancelledAt')" :value="formatDateTime(contract.cancelledAt)" />
              <InfoRow v-if="contract.cancelReason" :label="t('contracts.cancelReason')" :value="contract.cancelReason" />
            </div>
            <p v-if="contract.paymentTerms" class="mt-3 whitespace-pre-line rounded-lg bg-elevated/50 p-3 text-sm">
              <span class="font-medium">{{ t('contracts.paymentTerms') }}:</span> {{ contract.paymentTerms }}
            </p>
            <UButton
              v-if="contract.status !== 'DRAFT'"
              :to="`/verify-contract/${contract.verificationToken}`"
              target="_blank"
              color="neutral"
              variant="link"
              icon="i-lucide-shield-check"
              :label="t('contracts.verifyLink')"
              class="mt-2 px-0"
            />
          </PageSection>
        </aside>
      </div>
    </div>

    <ContractFormModal v-model:open="editOpen" :contract="contract" @saved="onSaved" />
    <ContractActivateModal v-model:open="activateOpen" :contract="contract" @saved="onSaved" />
    <ContractPaymentModal v-model:open="payOpen" :contract="contract" :mode="payMode" @saved="onSaved" />
    <ContractUseModal v-model:open="useOpen" :contract="contract" @issued="onIssued" />
  </div>
</template>
