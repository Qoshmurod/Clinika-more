<script setup lang="ts">
import type { PatientContract, PaymentMethod } from '~/types/api'
import { PAYMENT_METHODS } from '~/types/api'

/** `pay`: instalment on the contract. `refund` (admin, cancelled contracts): returns money beyond the used services. */
const props = defineProps<{ contract: PatientContract | null; mode: 'pay' | 'refund' }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [PatientContract] }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const labels = useLabels()
const { format } = useMoney()

const state = reactive<{ amount: number; method: PaymentMethod; text: string }>({ amount: 0, method: 'CASH', text: '' })
const busy = ref(false)
const max = computed(() => (props.mode === 'pay' ? props.contract?.summary.remaining : props.contract?.summary.refundable) ?? 0)
const methodItems = computed(() =>
  PAYMENT_METHODS.filter((m) => m !== 'CONTRACT').map((m) => ({ value: m as PaymentMethod, label: labels.paymentMethod(m), icon: PAYMENT_METHOD_ICON[m] })),
)
const invalid = computed(() => state.amount <= 0 || state.amount > max.value || (props.mode === 'refund' && state.text.trim().length < 2))

watch(open, (isOpen) => {
  if (isOpen) Object.assign(state, { amount: max.value, method: 'CASH', text: '' })
})

async function submit() {
  if (!props.contract || invalid.value) return
  busy.value = true
  try {
    const saved =
      props.mode === 'pay'
        ? await api.post<PatientContract>(`/patient-contracts/${props.contract.id}/pay`, { amount: state.amount, method: state.method, note: state.text.trim() || undefined })
        : await api.post<PatientContract>(`/patient-contracts/${props.contract.id}/refund`, { amount: state.amount, method: state.method, reason: state.text.trim() })
    toast.add({ title: t(props.mode === 'pay' ? 'toast.paymentSaved' : 'toast.refunded'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    emit('saved', saved)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="props.mode === 'pay' ? t('contracts.paymentTitle') : t('contracts.refundTitle')">
    <template #body>
      <div v-if="props.contract" class="space-y-4">
        <div class="grid grid-cols-3 gap-2 text-center">
          <div class="rounded-lg bg-elevated/60 p-2">
            <p class="text-xs text-muted">{{ t('common.total') }}</p>
            <MoneyText :value="props.contract.summary.billable" class="font-semibold" />
          </div>
          <div class="rounded-lg bg-success/10 p-2">
            <p class="text-xs text-muted">{{ t('payments.paid') }}</p>
            <MoneyText :value="props.contract.summary.netPaid" class="font-semibold text-success" />
          </div>
          <div class="rounded-lg bg-warning/10 p-2">
            <p class="text-xs text-muted">{{ props.mode === 'pay' ? t('payments.remaining') : t('contracts.refundable') }}</p>
            <MoneyText :value="max" class="font-semibold text-warning" />
          </div>
        </div>
        <UFormField :label="t('payments.method')">
          <URadioGroup v-model="state.method" :items="methodItems" orientation="horizontal" variant="card" indicator="hidden" />
        </UFormField>
        <UFormField :label="t('payments.amount')" :hint="t('payments.maxAmount', { amount: format(max) })">
          <UInputNumber v-model="state.amount" :min="0" :max="max" :step="1000" :step-snapping="false" class="w-full" :format-options="{ useGrouping: true, maximumFractionDigits: 2 }" />
        </UFormField>
        <UFormField :label="props.mode === 'pay' ? t('payments.note') : t('common.reason')" :required="props.mode === 'refund'">
          <UInput v-model="state.text" class="w-full" />
        </UFormField>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton
          :color="props.mode === 'pay' ? 'success' : 'warning'"
          icon="i-lucide-check"
          :loading="busy"
          :disabled="invalid"
          :label="props.mode === 'pay' ? t('contracts.pay') : t('contracts.refund')"
          @click="submit"
        />
      </div>
    </template>
  </UModal>
</template>
