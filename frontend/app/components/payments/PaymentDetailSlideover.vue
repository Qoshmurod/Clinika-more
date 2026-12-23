<script setup lang="ts">
import type { PatientContract, Payment, PaymentMethod, Receipt } from '~/types/api'
import { PAYMENT_METHODS } from '~/types/api'

const props = defineProps<{ paymentId: string | null }>()
const emit = defineEmits<{ close: []; changed: [Payment] }>()
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const labels = useLabels()
const { confirm } = useConfirm()
const { formatDateTime, isoDate } = useDate()

const open = computed({
  get: () => !!props.paymentId,
  set: (v: boolean) => {
    if (!v) emit('close')
  },
})
const payment = ref<Payment | null>(null)
const receipt = ref<Receipt | null>(null)
const loading = ref(false)
const view = ref<'details' | 'receipt'>('details')
const busy = ref(false)

// Contract payments are managed through the contract (backend refuses /payments/:id/pay|refund|cancel for them)
const isContractPayment = computed(() => !!payment.value?.patientContractId)
const contractsBase = '/admin/contracts'
const contractForPay = ref<PatientContract | null>(null)
const contractPayOpen = ref(false)

async function openContractPay() {
  if (!payment.value?.patientContractId) return
  contractForPay.value = await api.get<PatientContract>(`/patient-contracts/${payment.value.patientContractId}`, undefined, { toastError: true })
  contractPayOpen.value = true
}

async function onContractPaid() {
  await load()
  if (payment.value) emit('changed', payment.value)
}

async function load() {
  if (!props.paymentId) return
  loading.value = true
  receipt.value = null
  view.value = 'details'
  try {
    payment.value = await api.get<Payment>(`/payments/${props.paymentId}`, undefined, { toastError: true })
  } catch {
    emit('close')
  } finally {
    loading.value = false
  }
}
watch(() => props.paymentId, load, { immediate: true })

/** An online payment arrived or was returned while this card is open: refresh without the loading skeleton. */
async function refreshQuietly() {
  const id = props.paymentId
  if (!id) return
  const fresh = await api.get<Payment>(`/payments/${id}`).catch(() => null)
  if (!fresh || props.paymentId !== id) return
  payment.value = fresh
  receipt.value = null
}

async function showReceipt() {
  if (!payment.value) return
  view.value = 'receipt'
  if (!receipt.value) receipt.value = await api.get<Receipt>(`/payments/${payment.value.id}/receipt`, undefined, { toastError: true })
}

// Top-up (partial payment)
const payOpen = ref(false)
const pay = reactive<{ amount: number; method: PaymentMethod; note: string }>({ amount: 0, method: 'CASH', note: '' })
// CONTRACT money only tops up a CONTRACT payment (ruling R3): a cash / card payment has no contract to bill
const methodItems = computed(() =>
  PAYMENT_METHODS.filter((m) => m !== 'CONTRACT' || payment.value?.method === 'CONTRACT').map((m) => ({ value: m, label: labels.paymentMethod(m), icon: PAYMENT_METHOD_ICON[m] })),
)
function openPay() {
  if (!payment.value) return
  pay.amount = payment.value.remainingAmount
  pay.method = payment.value.method
  pay.note = ''
  payOpen.value = true
}
async function submitPay() {
  if (!payment.value) return
  busy.value = true
  try {
    payment.value = await api.post<Payment>(`/payments/${payment.value.id}/pay`, { amount: pay.amount, method: pay.method, note: pay.note || undefined })
    receipt.value = null
    payOpen.value = false
    toast.add({ title: t('toast.paymentSaved'), color: 'success', icon: 'i-lucide-check' })
    emit('changed', payment.value)
  } finally {
    busy.value = false
  }
}

async function refund() {
  if (!payment.value) return
  const r = await confirm({
    title: t('payments.refundTitle'),
    description: t('payments.refundDescription', { amount: useMoney().format(payment.value.paidAmount - payment.value.refundedAmount) }),
    confirmLabel: t('payments.refund'),
    color: 'warning',
    icon: 'i-lucide-undo-2',
    inputLabel: t('common.reason'),
    inputRequired: true,
    inputMinLength: 2,
    inputMaxLength: 500,
  })
  if (!r.confirmed) return
  busy.value = true
  try {
    payment.value = await api.post<Payment>(`/payments/${payment.value.id}/refund`, { reason: r.value })
    toast.add({ title: t('toast.refunded'), color: 'success', icon: 'i-lucide-check' })
    emit('changed', payment.value)
  } finally {
    busy.value = false
  }
}

async function cancel() {
  if (!payment.value) return
  const r = await confirm({
    title: t('payments.cancelTitle'),
    description: t('payments.cancelDescription'),
    confirmLabel: t('payments.cancel'),
    color: 'error',
    icon: 'i-lucide-ban',
    inputLabel: t('common.reason'),
    inputRequired: true,
    inputMinLength: 2,
    inputMaxLength: 500,
  })
  if (!r.confirmed) return
  busy.value = true
  try {
    payment.value = await api.post<Payment>(`/payments/${payment.value.id}/cancel`, { reason: r.value })
    toast.add({ title: t('toast.paymentCancelled'), color: 'success', icon: 'i-lucide-check' })
    emit('changed', payment.value)
  } finally {
    busy.value = false
  }
}

const canPay = computed(() => auth.can('PAYMENTS_CREATE') && !!payment.value && payment.value.remainingAmount > 0 && ['UNPAID', 'PARTIALLY_PAID'].includes(payment.value.status) && !isContractPayment.value)
const canRefund = computed(
  () => auth.can('PAYMENTS_EDIT') && !!payment.value && payment.value.paidAmount - payment.value.refundedAmount > 0 && payment.value.status !== 'CANCELLED' && !isContractPayment.value,
)
const canCancel = computed(() => auth.can('PAYMENTS_CREATE') && !!payment.value && payment.value.paidAmount === 0 && !['CANCELLED', 'REFUNDED'].includes(payment.value.status) && !isContractPayment.value)
// Edit (spec §5.3): the same pre-checks as the backend, so the button explains itself
const editOpen = ref(false)
/** Ruling R4: a closed day (created or movement day) locks edit / delete / cancel until the super admin reopens it. */
const dayClosedBlocker = computed(() => (payment.value?.dayClosed ? t('payments.blocked.DAY_CLOSED') : null))
const editBlocker = computed<string | null>(() => {
  const p = payment.value
  if (!p) return null
  if (dayClosedBlocker.value) return dayClosedBlocker.value
  if (p.status === 'CANCELLED') return t('payments.blocked.CANCELLED')
  if (isContractPayment.value) return t('payments.blocked.CONTRACT_PAYMENT')
  if (p.refundedAmount > 0) return t('payments.blocked.REFUNDED')
  if ((p.transactions ?? []).some((tx) => isoDate(new Date(tx.createdAt)) !== isoDate(new Date(p.createdAt)))) return t('payments.blocked.LATER_MOVEMENTS')
  return null
})
const canEdit = computed(() => auth.can('PAYMENTS_EDIT') && !!payment.value)
function onEdited(saved: Payment) {
  payment.value = saved
  receipt.value = null
  toast.add({
    title: t('toast.paymentEdited'),
    color: 'success',
    icon: 'i-lucide-check',
    actions: [{ label: t('payments.printNewReceipt'), icon: 'i-lucide-printer', onClick: () => void showReceipt() }],
  })
  emit('changed', saved)
}

// Soft delete (spec §5.4): disabled with the reason as tooltip when the backend would refuse
const deleteBlocker = computed<string | null>(() => {
  if (!payment.value) return null
  if (dayClosedBlocker.value) return dayClosedBlocker.value
  if (isContractPayment.value) return t('payments.blocked.CONTRACT_PAYMENT')
  if (payment.value.queueTickets?.some((tk) => tk.status === 'IN_PROGRESS')) return t('payments.blocked.TICKETS_IN_PROGRESS')
  return null
})
const canDelete = computed(() => auth.can('PAYMENTS_DELETE') && !!payment.value)

async function remove() {
  if (!payment.value) return
  const current = payment.value
  const r = await confirm({
    title: t('payments.deleteTitle', { n: current.receiptNumber }),
    description: t('payments.deleteDescription'),
    confirmLabel: t('payments.delete'),
    color: 'error',
    icon: 'i-lucide-trash-2',
    inputLabel: t('common.reason'),
    inputRequired: true,
    inputMinLength: 3,
    inputMaxLength: 500,
  })
  if (!r.confirmed) return
  busy.value = true
  try {
    await api.del<{ ok: true }>(`/payments/${current.id}`, { body: { reason: r.value } })
    toast.add({ title: t('toast.paymentDeleted'), color: 'success', icon: 'i-lucide-check' })
    emit('changed', current)
    emit('close')
  } finally {
    busy.value = false
  }
}

const canContractPay = computed(
  () => auth.can('PAYMENTS_CREATE') && isContractPayment.value && !!payment.value && payment.value.remainingAmount > 0 && ['UNPAID', 'PARTIALLY_PAID'].includes(payment.value.status),
)
</script>

<template>
  <USlideover v-model:open="open" :title="payment ? t('payments.detailTitle', { n: payment.receiptNumber }) : t('payments.detail')" :ui="{ content: 'max-w-xl' }">
    <template #body>
      <div v-if="loading || !payment" class="space-y-3">
        <USkeleton v-for="i in 8" :key="i" class="h-8" />
      </div>
      <div v-else-if="view === 'receipt'">
        <UButton color="neutral" variant="ghost" icon="i-lucide-arrow-left" :label="t('common.back')" class="no-print -ml-2 mb-3" @click="view = 'details'" />
        <ReceiptView v-if="receipt" :receipt="receipt" :payment-id="payment.id" />
        <USkeleton v-else class="mx-auto h-96 w-80" />
      </div>
      <div v-else class="space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p class="text-sm text-muted">{{ t('payments.patient') }}</p>
            <p class="font-semibold text-highlighted">{{ personName(payment.patient, true) }}</p>
            <p class="text-xs text-muted">{{ payment.patient?.patientCode }} · {{ payment.patient?.phone }}</p>
          </div>
          <StatusBadge kind="payment" :value="payment.status" size="lg" />
        </div>

        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div class="rounded-lg bg-elevated/60 p-3">
            <p class="text-xs text-muted">{{ t('common.total') }}</p>
            <MoneyText :value="payment.totalAmount" class="font-semibold" />
          </div>
          <div class="rounded-lg bg-success/10 p-3">
            <p class="text-xs text-muted">{{ t('payments.paid') }}</p>
            <MoneyText :value="payment.paidAmount" class="font-semibold text-success" />
          </div>
          <div class="rounded-lg bg-warning/10 p-3">
            <p class="text-xs text-muted">{{ t('payments.remaining') }}</p>
            <MoneyText :value="payment.remainingAmount" class="font-semibold text-warning" />
          </div>
          <div class="rounded-lg bg-elevated/60 p-3">
            <p class="text-xs text-muted">{{ t('payments.refunded') }}</p>
            <MoneyText :value="payment.refundedAmount" class="font-semibold" />
          </div>
        </div>

        <div class="divide-y divide-default rounded-lg border border-default px-3">
          <InfoRow :label="t('payments.method')" icon="i-lucide-credit-card">{{ labels.paymentMethod(payment.method) }}</InfoRow>
          <InfoRow v-if="payment.contract" :label="t('payments.contractNumber')" icon="i-lucide-file-signature">
            {{ payment.contract.contractNumber }}<span v-if="payment.contract.organization" class="text-muted"> · {{ payment.contract.organization }}</span>
          </InfoRow>
          <InfoRow v-if="payment.patientContract" :label="t('contracts.number')" icon="i-lucide-file-signature">
            <ULink :to="`${contractsBase}/${payment.patientContract.id}`" class="font-mono">{{ payment.patientContract.contractNumber }}</ULink>
          </InfoRow>
          <InfoRow :label="t('common.createdAt')" :value="formatDateTime(payment.createdAt)" icon="i-lucide-calendar" />
          <InfoRow :label="t('payments.cashier')" :value="personName(payment.createdBy)" icon="i-lucide-user" />
          <InfoRow v-if="payment.note" :label="t('payments.note')" :value="payment.note" icon="i-lucide-sticky-note" />
          <InfoRow v-if="payment.editedAt" :label="t('payments.edited')" icon="i-lucide-pencil">
            {{ formatDateTime(payment.editedAt) }} · {{ personName(payment.editedBy) }}<span v-if="payment.editReason" class="text-muted"> · {{ payment.editReason }}</span>
          </InfoRow>
        </div>
        <UAlert v-if="isContractPayment" color="info" variant="subtle" icon="i-lucide-info" :title="t('contracts.paymentManagedByContract')" />

        <div>
          <h4 class="mb-2 text-sm font-semibold text-highlighted">{{ t('payments.services') }}</h4>
          <ul class="divide-y divide-default rounded-lg border border-default">
            <li v-for="item in payment.items" :key="item.id" class="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
              <div class="min-w-0">
                <p class="truncate font-medium">{{ item.serviceName }}</p>
                <p class="text-xs text-muted">{{ item.serviceCode }}<template v-if="item.doctor"> · {{ doctorName(item.doctor) }}</template></p>
              </div>
              <MoneyText :value="item.amount" />
            </li>
          </ul>
        </div>

        <div v-if="payment.queueTickets?.length">
          <h4 class="mb-2 text-sm font-semibold text-highlighted">{{ t('payments.tickets') }}</h4>
          <div class="flex flex-wrap gap-2">
            <div v-for="tk in payment.queueTickets" :key="tk.id" class="flex items-center gap-2 rounded-lg border border-default px-3 py-2">
              <span class="font-mono text-lg font-bold">{{ tk.ticketNumber }}</span>
              <StatusBadge kind="queue" :value="tk.status" size="sm" />
            </div>
          </div>
        </div>

        <OnlinePaymentPanel :payment-id="payment.id" @changed="refreshQuietly" />

        <div v-if="payment.transactions?.length">
          <h4 class="mb-2 text-sm font-semibold text-highlighted">{{ t('payments.transactions') }}</h4>
          <ul class="space-y-2">
            <li v-for="tx in payment.transactions" :key="tx.id" class="flex items-center justify-between rounded-lg border border-default px-3 py-2 text-sm">
              <div class="flex items-center gap-2">
                <UIcon :name="tx.type === 'REFUND' ? 'i-lucide-undo-2' : PAYMENT_METHOD_ICON[tx.method]" class="size-4" :class="tx.type === 'REFUND' ? 'text-warning' : 'text-success'" />
                <div>
                  <p class="font-medium">{{ tx.type === 'REFUND' ? t('payments.refund') : labels.paymentMethod(tx.method) }}</p>
                  <p class="text-xs text-muted">{{ formatDateTime(tx.createdAt) }} · {{ personName(tx.createdBy) }}</p>
                  <p v-if="tx.note" class="text-xs text-muted">{{ tx.note }}</p>
                </div>
              </div>
              <MoneyText :value="tx.type === 'REFUND' ? -tx.amount : tx.amount" :class="tx.type === 'REFUND' ? 'text-warning' : 'text-success'" class="font-semibold" />
            </li>
          </ul>
        </div>
      </div>
    </template>
    <template v-if="payment && view === 'details'" #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <UTooltip v-if="canEdit" :text="editBlocker ?? undefined" :disabled="!editBlocker">
          <UButton color="neutral" variant="outline" icon="i-lucide-pencil" :disabled="!!editBlocker" :label="t('payments.edit')" @click="editOpen = true" />
        </UTooltip>
        <UTooltip v-if="canDelete" :text="deleteBlocker ?? undefined" :disabled="!deleteBlocker">
          <UButton color="error" variant="ghost" icon="i-lucide-trash-2" :loading="busy" :disabled="!!deleteBlocker" :label="t('payments.delete')" @click="remove" />
        </UTooltip>
        <UTooltip v-if="canCancel" :text="dayClosedBlocker ?? undefined" :disabled="!dayClosedBlocker">
          <UButton color="error" variant="ghost" icon="i-lucide-ban" :loading="busy" :disabled="!!dayClosedBlocker" :label="t('payments.cancel')" @click="cancel" />
        </UTooltip>
        <UButton v-if="canRefund" color="warning" variant="soft" icon="i-lucide-undo-2" :loading="busy" :label="t('payments.refund')" @click="refund" />
        <UButton v-if="canPay" color="success" icon="i-lucide-plus" :label="t('payments.addPayment')" @click="openPay" />
        <UButton v-if="canContractPay" color="success" icon="i-lucide-plus" :label="t('payments.addPayment')" @click="openContractPay" />
        <UButton
          v-if="payment.patientContract"
          :to="`${contractsBase}/${payment.patientContract.id}`"
          color="neutral"
          variant="outline"
          icon="i-lucide-file-signature"
          :label="t('contracts.openContract')"
        />
        <UButton color="neutral" variant="outline" icon="i-lucide-receipt" :label="t('payments.receipt')" @click="showReceipt" />
      </div>
    </template>
  </USlideover>

  <UModal v-model:open="payOpen" :title="t('payments.addPayment')">
    <template #body>
      <div class="space-y-4">
        <UFormField :label="t('payments.method')">
          <URadioGroup v-model="pay.method" :items="methodItems" orientation="horizontal" variant="card" indicator="hidden" />
        </UFormField>
        <UFormField :label="t('payments.amount')" :hint="payment ? t('payments.maxAmount', { amount: useMoney().format(payment.remainingAmount) }) : undefined">
          <UInputNumber v-model="pay.amount" :min="1" :max="payment?.remainingAmount" :step="1000" :step-snapping="false" class="w-full" :format-options="{ useGrouping: true, maximumFractionDigits: 0 }" />
        </UFormField>
        <UFormField :label="t('payments.note')">
          <UInput v-model="pay.note" class="w-full" />
        </UFormField>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="payOpen = false" />
        <UButton :loading="busy" :disabled="pay.amount <= 0" icon="i-lucide-check" :label="t('common.save')" @click="submitPay" />
      </div>
    </template>
  </UModal>

  <PaymentEditModal v-model:open="editOpen" :payment="payment" @saved="onEdited" />
  <ContractPaymentModal v-model:open="contractPayOpen" :contract="contractForPay" mode="pay" @saved="onContractPaid" />
</template>
