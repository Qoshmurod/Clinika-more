<script setup lang="ts">
import type { PatientContract, PaymentMethod } from '~/types/api'
import { PAYMENT_METHODS } from '~/types/api'

/** DRAFT → ACTIVE after the patient signed; optionally takes the first payment in the same request. */
const props = defineProps<{ contract: PatientContract | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [PatientContract] }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const labels = useLabels()
const { format } = useMoney()

const signed = ref(false)
const withPayment = ref(false)
const amount = ref(0)
const method = ref<PaymentMethod>('CASH')
const busy = ref(false)
const total = computed(() => props.contract?.totalAmount ?? 0)
const methodItems = computed(() =>
  PAYMENT_METHODS.filter((m) => m !== 'CONTRACT').map((m) => ({ value: m as PaymentMethod, label: labels.paymentMethod(m), icon: PAYMENT_METHOD_ICON[m] })),
)

watch(open, (isOpen) => {
  if (!isOpen) return
  signed.value = false
  withPayment.value = false
  amount.value = total.value
  method.value = 'CASH'
})

const paymentInvalid = computed(() => withPayment.value && !(Number.isFinite(amount.value) && amount.value > 0))

async function submit() {
  if (!props.contract || !signed.value || paymentInvalid.value) return
  busy.value = true
  try {
    const body = withPayment.value ? { initialPayment: { amount: amount.value, method: method.value } } : {}
    const saved = await api.post<PatientContract>(`/patient-contracts/${props.contract.id}/activate`, body)
    toast.add({ title: t('toast.contractActivated'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    emit('saved', saved)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="t('contracts.activateTitle')" :description="t('contracts.activateHint')">
    <template #body>
      <div class="space-y-4">
        <UCheckbox v-model="signed" :label="t('contracts.activateConfirm')" />
        <USwitch v-model="withPayment" :label="t('contracts.initialPayment')" />
        <template v-if="withPayment">
          <URadioGroup v-model="method" :items="methodItems" orientation="horizontal" variant="card" indicator="hidden" />
          <UFormField :label="t('payments.amount')" :hint="t('payments.maxAmount', { amount: format(total) })">
            <UInputNumber v-model="amount" :min="0" :max="total" :step="1000" :step-snapping="false" class="w-full" :format-options="{ useGrouping: true, maximumFractionDigits: 2 }" />
          </UFormField>
        </template>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton color="success" icon="i-lucide-badge-check" :loading="busy" :disabled="!signed || paymentInvalid" :label="t('contracts.activate')" @click="submit" />
      </div>
    </template>
  </UModal>
</template>
