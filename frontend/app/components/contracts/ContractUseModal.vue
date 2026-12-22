<script setup lang="ts">
import type { ContractUseResult, Doctor, PatientContract } from '~/types/api'

/** Issues queue tickets for contract services: one unit of every ticked line, no payment is taken. */
const props = defineProps<{ contract: PatientContract | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ issued: [ContractUseResult] }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { format } = useMoney()
const { isoDate } = useDate()

const doctors = ref<Doctor[]>([])
const loadingDoctors = ref(false)
const selectedIds = ref<string[]>([])
const doctorOf = ref<Record<string, string | undefined>>({})
const idempotencyKey = ref('')
const busy = ref(false)
const result = ref<ContractUseResult | null>(null)

const available = computed(() => props.contract?.items.filter((i) => i.remainingQuantity > 0) ?? [])
const doctorsFor = (serviceId: string) => doctors.value.filter((d) => d.isAvailable && d.services?.some((s) => s.id === serviceId))
const doctorItems = (serviceId: string) =>
  doctorsFor(serviceId).map((d) => ({ value: d.id, label: `${doctorName(d)} · ${t('queues.roomShort', { room: d.roomNumber })}` }))

watch(open, async (isOpen) => {
  if (!isOpen) return
  result.value = null
  selectedIds.value = []
  // One key per attempt: a retry after a network error reuses it, the next patient gets a new one.
  idempotencyKey.value = crypto.randomUUID()
  loadingDoctors.value = true
  try {
    doctors.value = await api.get<Doctor[]>('/doctors', { available: true, limit: 100 })
  } finally {
    loadingDoctors.value = false
  }
  // Pre-select the contract's default doctor only while that doctor is taking patients.
  const defaults: Record<string, string | undefined> = {}
  for (const item of available.value) {
    const options = doctorsFor(item.serviceId)
    defaults[item.id] = options.find((d) => d.id === item.doctor?.id)?.id ?? (options.length === 1 ? options[0]?.id : undefined)
  }
  doctorOf.value = defaults
})

function toggle(id: string, checked: boolean) {
  selectedIds.value = checked ? [...selectedIds.value, id] : selectedIds.value.filter((x) => x !== id)
}

const chosen = computed(() => available.value.filter((i) => selectedIds.value.includes(i.id)))
const shortfall = computed(() => {
  const prepaid = props.contract?.summary.availableToUse
  if (prepaid === null || prepaid === undefined) return 0
  const value = chosen.value.reduce((sum, i) => sum + i.price, 0)
  return Math.max(0, Math.round((value - prepaid) * 100) / 100)
})
const expired = computed(() => !!props.contract?.validUntil && props.contract.validUntil < isoDate())
const canSubmit = computed(
  () => chosen.value.length > 0 && chosen.value.every((i) => doctorOf.value[i.id]) && shortfall.value === 0 && !expired.value && !busy.value,
)

async function submit() {
  if (!props.contract || !canSubmit.value) return
  busy.value = true
  try {
    result.value = await api.post<ContractUseResult>(`/patient-contracts/${props.contract.id}/use`, {
      idempotencyKey: idempotencyKey.value,
      items: chosen.value.map((i) => ({ contractItemId: i.id, doctorId: doctorOf.value[i.id] })),
    })
    toast.add({
      title: t('toast.queueCreated', { tickets: result.value.tickets.map((tk) => tk.ticketNumber).join(', ') }),
      color: 'success',
      icon: 'i-lucide-check-circle',
    })
    emit('issued', result.value)
  } finally {
    busy.value = false
  }
}

function print() {
  window.print()
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('contracts.useTitle')"
    :description="props.contract ? `${props.contract.contractNumber} · ${personName(props.contract.patient)}` : undefined"
    :ui="{ content: 'sm:max-w-2xl' }"
  >
    <template #body>
      <template v-if="result">
        <ContractTicketSlip :contract="result.contract" :tickets="result.tickets" />
        <!-- Printed copy lives outside the modal, whose scroll container would clip it on paper -->
        <Teleport to="body">
          <ContractTicketSlip class="print-area hidden print:block" :contract="result.contract" :tickets="result.tickets" />
        </Teleport>
      </template>
      <div v-else class="space-y-3">
        <UAlert v-if="expired" color="error" variant="subtle" icon="i-lucide-calendar-x" :title="t('contracts.expired')" />
        <p class="text-sm text-muted">{{ t('contracts.useHint') }}</p>
        <div v-if="loadingDoctors" class="space-y-2">
          <USkeleton v-for="i in 3" :key="i" class="h-14" />
        </div>
        <EmptyState v-else-if="!available.length" :title="t('contracts.nothingLeft')" icon="i-lucide-package-check" compact />
        <ul v-else class="divide-y divide-default rounded-lg border border-default">
          <li v-for="item in available" :key="item.id" class="grid gap-3 p-3 sm:grid-cols-[1fr_240px] sm:items-center">
            <UCheckbox :model-value="selectedIds.includes(item.id)" @update:model-value="(v) => toggle(item.id, v === true)">
              <template #label>
                <span class="font-medium">{{ item.serviceName }}</span>
                <span class="block text-xs text-muted">{{ t('contracts.remainingUnits', { n: item.remainingQuantity }) }} · {{ format(item.price) }}</span>
              </template>
            </UCheckbox>
            <USelect
              v-model="doctorOf[item.id]"
              :items="doctorItems(item.serviceId)"
              :placeholder="doctorItems(item.serviceId).length ? t('checkout.chooseDoctor') : t('checkout.noDoctor')"
              :disabled="!doctorItems(item.serviceId).length"
              icon="i-lucide-stethoscope"
              class="w-full"
            />
          </li>
        </ul>
        <UAlert v-if="shortfall > 0" color="warning" variant="subtle" icon="i-lucide-wallet" :title="t('contracts.insufficient', { amount: format(shortfall) })" />
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <template v-if="result">
          <UButton color="neutral" variant="outline" icon="i-lucide-printer" :label="t('receipt.print')" @click="print" />
          <UButton :label="t('contracts.close')" @click="open = false" />
        </template>
        <template v-else>
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-ticket" :loading="busy" :disabled="!canSubmit" :label="t('contracts.issueTickets')" @click="submit" />
        </template>
      </div>
    </template>
  </UModal>
</template>
