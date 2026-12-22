<script setup lang="ts">
import type { ContractBalance } from '~/types/api'

/**
 * Remaining amount of a contract with an amount limit: remaining sum plus a bar coloured by the alert level
 * (ok / past the alert percent / exhausted). Contracts without a limit show a dash or "no limit".
 */
const props = defineProps<{ balance: ContractBalance | null | undefined; compact?: boolean }>()
const { t } = useI18n()

const color = computed(() => {
  const level = props.balance?.level ?? 0
  return level === 2 ? ('error' as const) : level === 1 ? ('warning' as const) : ('success' as const)
})
const textClass = computed(() => ({ error: 'text-error', warning: 'text-warning', success: 'text-highlighted' })[color.value])
const percent = computed(() => Math.min(100, Math.max(0, props.balance?.usedPercent ?? 0)))
</script>

<template>
  <span v-if="!props.balance" class="text-muted">{{ props.compact ? '—' : t('orgContracts.balance.noLimit') }}</span>
  <div v-else class="min-w-32 space-y-1">
    <div class="flex items-center justify-between gap-2 text-xs">
      <MoneyText :value="props.balance.remaining" :class="textClass" />
      <span class="tabular text-muted">{{ percent }}%</span>
    </div>
    <UProgress :model-value="percent" :color="color" size="xs" />
    <p v-if="!props.compact" class="text-xs text-muted">
      {{ t('orgContracts.balance.usedOf') }} <MoneyText :value="props.balance.used" /> / <MoneyText :value="props.balance.amountLimit" />
    </p>
  </div>
</template>
