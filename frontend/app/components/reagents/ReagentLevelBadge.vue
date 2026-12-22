<script setup lang="ts">
import type { StockLevel } from '~/types/api'

/** In stock / running low / out of stock (an inactive reagent shows as inactive). */
const props = defineProps<{ level: StockLevel; isActive?: boolean }>()
const { t } = useI18n()

const state = computed(() => {
  if (props.isActive === false) return { label: t('reagents.status.inactive'), color: 'neutral' as const, icon: 'i-lucide-power-off' }
  if (props.level === 2) return { label: t('reagents.status.out'), color: 'error' as const, icon: 'i-lucide-circle-x' }
  if (props.level === 1) return { label: t('reagents.status.low'), color: 'warning' as const, icon: 'i-lucide-triangle-alert' }
  return { label: t('reagents.status.ok'), color: 'success' as const, icon: 'i-lucide-circle-check' }
})
</script>

<template>
  <UBadge :color="state.color" variant="subtle" :icon="state.icon">{{ state.label }}</UBadge>
</template>
