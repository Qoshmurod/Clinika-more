<script setup lang="ts">
import type { OrgContract } from '~/types/api'

/** Active / inactive / expired / not started yet (the server decides `usable` in the clinic's timezone). */
const props = defineProps<{ contract: Pick<OrgContract, 'isActive' | 'usable' | 'startDate' | 'endDate'> }>()
const { t } = useI18n()
const { isoDate } = useDate()

const state = computed(() => {
  const c = props.contract
  if (!c.isActive) return { key: 'inactive', color: 'neutral' as const }
  if (c.usable) return { key: 'active', color: 'success' as const }
  return c.endDate && c.endDate < isoDate() ? { key: 'expired', color: 'error' as const } : { key: 'notStarted', color: 'warning' as const }
})
</script>

<template>
  <UBadge :color="state.color" variant="subtle">{{ t(`orgContracts.status.${state.key}`) }}</UBadge>
</template>
