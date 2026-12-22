<script setup lang="ts">
import type { DayClosure, PaymentMethod } from '~/types/api'
import { PAYMENT_METHODS } from '~/types/api'

/** Bottom panel: selected (or closed) signed totals per method (a refund day can be negative), Excel download, close / reopen. */
const props = defineProps<{
  byMethod: Partial<Record<PaymentMethod, number>>
  total: number
  lines: number
  closure: DayClosure | null
  canClose: boolean
  canReopen: boolean
  closing?: boolean
  downloading?: boolean
}>()
const emit = defineEmits<{ download: []; close: []; reopen: [] }>()
const { t } = useI18n()
const labels = useLabels()
const { formatDateTime } = useDate()
/** Only cash is closed now; other methods appear only for days closed before that rule. */
const methods = computed(() => PAYMENT_METHODS.filter((m) => m === 'CASH' || (props.byMethod[m] ?? 0) !== 0))
</script>

<template>
  <div class="sticky bottom-0 z-10 rounded-xl border border-default bg-default/95 p-4 shadow-lg backdrop-blur">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div v-for="m in methods" :key="m" class="text-sm">
          <p class="flex items-center gap-1 text-xs text-muted"><UIcon :name="PAYMENT_METHOD_ICON[m]" class="size-3.5" />{{ labels.paymentMethod(m) }}</p>
          <MoneyText :value="props.byMethod[m] ?? 0" class="font-semibold" :class="(props.byMethod[m] ?? 0) < 0 ? 'text-warning' : ''" />
        </div>
        <USeparator orientation="vertical" class="hidden h-10 sm:block" />
        <div>
          <p class="text-xs text-muted">{{ props.closure ? t('dayClose.closedTotal') : t('dayClose.selectedTotal', { n: props.lines }) }}</p>
          <MoneyText :value="props.total" class="text-lg font-bold text-primary" />
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-file-spreadsheet"
          :loading="props.downloading"
          :disabled="!props.lines"
          :label="t('dayClose.downloadExcel')"
          @click="emit('download')"
        />
        <UButton v-if="props.closure && props.canReopen" color="warning" variant="soft" icon="i-lucide-lock-open" :label="t('dayClose.reopen')" @click="emit('reopen')" />
        <UButton v-if="!props.closure" icon="i-lucide-lock" :loading="props.closing" :disabled="!props.canClose" :label="t('dayClose.close')" @click="emit('close')" />
      </div>
    </div>
    <p v-if="props.closure" class="mt-2 text-xs text-muted">
      {{ t('dayClose.closedBy', { date: formatDateTime(props.closure.closedAt), name: personName(props.closure.closedBy) }) }}
      <template v-if="props.closure.note"> · {{ props.closure.note }}</template>
    </p>
  </div>
</template>
