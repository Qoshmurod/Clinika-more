<script setup lang="ts">
import type { DayClosePayment, PaymentMethod } from '~/types/api'

/**
 * One payment of the day: a line per movement method (signed money of the day) or — when the money came in a single
 * method with net > 0 — a line per service. Either the payment lines or the service lines are selected, never both
 * (spec §4.7). A negative net (refund today of an earlier payment) is a payment line taking net…0 (ruling R2).
 */
const props = defineProps<{
  payment: DayClosePayment
  /** Selected lines → amount (shared with the page). */
  amounts: Record<string, number>
  readonly?: boolean
}>()
const emit = defineEmits<{
  togglePayment: [method: PaymentMethod]
  toggleItem: [paymentItemId: string]
  amount: [key: string, value: number]
}>()
const { t } = useI18n()
const labels = useLabels()
const { formatTime, formatDateTime } = useDate()
const expanded = ref(false)

const methods = computed(() => methodsOf(props.payment))
const single = computed(() => allowsItemLines(props.payment))
const singleMethod = computed(() => itemMethodOf(props.payment))
const net = (m: PaymentMethod): number => props.payment.dayByMethod[m] ?? 0
const itemKey = (itemId: string) => lineKey(props.payment.paymentId, singleMethod.value!, itemId)
const selectedItems = computed(() => props.payment.items.filter((i) => props.amounts[itemKey(i.paymentItemId)] !== undefined).length)
/** Σ selected per method outside the signed day net → red (the backend refuses it too). */
const overLimit = (m: PaymentMethod): boolean => {
  const prefix = `${props.payment.paymentId}|${m}|`
  const sum = Object.entries(props.amounts)
    .filter(([k]) => k.startsWith(prefix))
    .reduce((acc, [, v]) => acc + v, 0)
  return !withinDayNet(roundMoney(sum), net(m))
}
watch(selectedItems, (n) => {
  if (n > 0) expanded.value = true
})
</script>

<template>
  <div class="rounded-lg border border-default" :class="props.payment.closedAfter ? 'border-warning/50 bg-warning/5' : ''">
    <div class="flex flex-wrap items-start gap-x-4 gap-y-2 px-3 py-2.5">
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        :icon="expanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
        :aria-label="t('dayClose.services')"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      />
      <div class="min-w-48 flex-1">
        <p class="flex flex-wrap items-center gap-2">
          <span class="font-mono text-xs">{{ props.payment.receiptNumber }}</span>
          <span class="text-xs text-muted tabular">{{ props.payment.createdOnDay ? formatTime(props.payment.createdAt) : formatDateTime(props.payment.createdAt) }}</span>
          <StatusBadge kind="payment" :value="props.payment.status" size="sm" />
          <UBadge v-if="props.payment.closedAfter" color="warning" variant="subtle" size="sm" icon="i-lucide-clock-alert">{{ t('dayClose.closedAfter') }}</UBadge>
        </p>
        <p class="truncate font-medium text-highlighted">{{ props.payment.patient.fullName }}</p>
        <p class="text-xs text-muted">
          {{ props.payment.patient.patientCode }} · {{ labels.paymentMethod(props.payment.paymentMethod) }} ·
          <MoneyText :value="props.payment.totalAmount" />
          <template v-if="props.payment.contract"> · {{ props.payment.contract.contractNumber }}<template v-if="props.payment.contract.organization"> ({{ props.payment.contract.organization }})</template></template>
        </p>
      </div>
      <!-- payment lines: one per movement method -->
      <div class="flex flex-col gap-1.5">
        <div v-for="m in methods" :key="m" class="flex items-center gap-2">
          <UCheckbox
            :model-value="props.amounts[lineKey(props.payment.paymentId, m)] !== undefined"
            :disabled="props.readonly"
            :aria-label="`${props.payment.receiptNumber} ${labels.paymentMethod(m)}`"
            @update:model-value="emit('togglePayment', m)"
          />
          <span class="flex w-28 items-center gap-1.5 text-sm">
            <UIcon :name="PAYMENT_METHOD_ICON[m]" class="size-4 text-muted" />{{ labels.paymentMethod(m) }}
          </span>
          <UBadge v-if="net(m) < 0" color="warning" variant="subtle" size="sm" icon="i-lucide-undo-2">{{ t('dayClose.refundLine') }}</UBadge>
          <MoneyText :value="net(m)" class="w-28 text-right text-sm" :class="net(m) < 0 ? 'text-warning' : 'text-muted'" />
          <UInputNumber
            v-if="props.amounts[lineKey(props.payment.paymentId, m)] !== undefined"
            :model-value="props.amounts[lineKey(props.payment.paymentId, m)]"
            :min="amountBounds(net(m)).min"
            :max="amountBounds(net(m)).max"
            :disabled="props.readonly"
            :color="overLimit(m) ? 'error' : undefined"
            size="sm"
            class="w-36"
            :format-options="{ useGrouping: true, maximumFractionDigits: 2 }"
            @update:model-value="(v: number | null | undefined) => emit('amount', lineKey(props.payment.paymentId, m), Number(v ?? 0))"
          />
          <span v-else-if="overLimit(m)" class="w-36 text-xs text-error">{{ t('dayClose.overLimit') }}</span>
          <span v-else class="w-36" />
        </div>
      </div>
    </div>

    <div v-if="expanded" class="border-t border-default bg-elevated/30 px-3 py-2">
      <p v-if="!single" class="mb-1 text-xs text-muted">{{ isMixed(props.payment) ? t('dayClose.mixedHint') : t('dayClose.perMethodHint') }}</p>
      <ul class="divide-y divide-default">
        <li v-for="item in props.payment.items" :key="item.paymentItemId" class="flex flex-wrap items-center gap-2 py-1.5 text-sm">
          <UCheckbox
            v-if="single"
            :model-value="props.amounts[itemKey(item.paymentItemId)] !== undefined"
            :disabled="props.readonly"
            :aria-label="item.serviceName"
            @update:model-value="emit('toggleItem', item.paymentItemId)"
          />
          <span class="min-w-0 flex-1">
            <span class="block truncate">{{ item.serviceName }}</span>
            <span class="block text-xs text-muted">{{ item.departmentName }}<template v-if="item.doctorName"> · {{ item.doctorName }}</template></span>
          </span>
          <MoneyText :value="item.amount" class="w-28 text-right text-muted" />
          <UInputNumber
            v-if="single && props.amounts[itemKey(item.paymentItemId)] !== undefined"
            :model-value="props.amounts[itemKey(item.paymentItemId)]"
            :min="0"
            :disabled="props.readonly"
            :color="overLimit(singleMethod!) ? 'error' : undefined"
            size="sm"
            class="w-36"
            :format-options="{ useGrouping: true, maximumFractionDigits: 2 }"
            @update:model-value="(v: number | null | undefined) => emit('amount', itemKey(item.paymentItemId), Number(v ?? 0))"
          />
          <span v-else class="w-36" />
        </li>
      </ul>
    </div>
  </div>
</template>
