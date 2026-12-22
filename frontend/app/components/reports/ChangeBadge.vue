<script setup lang="ts">
/** Month-over-month change in percent: green up, red down, "new" when the previous month had nothing. */
const props = defineProps<{ change: number | null; current: number }>()
const { t, locale } = useI18n()

const text = computed(() => {
  if (props.change === null) return props.current > 0 ? t('reports.compare.new') : '—'
  const abs = Math.abs(props.change).toLocaleString(locale.value === 'en' ? 'en-US' : 'ru-RU', { maximumFractionDigits: 1 })
  return props.change > 0 ? `+${abs}%` : props.change < 0 ? `−${abs}%` : '0%'
})
const color = computed<'success' | 'error' | 'neutral' | 'info'>(() => {
  if (props.change === null) return props.current > 0 ? 'info' : 'neutral'
  return props.change > 0 ? 'success' : props.change < 0 ? 'error' : 'neutral'
})
const icon = computed(() =>
  props.change === null || props.change === 0 ? undefined : props.change > 0 ? 'i-lucide-trending-up' : 'i-lucide-trending-down',
)
</script>

<template>
  <UBadge :color="color" variant="soft" :icon="icon" class="tabular">{{ text }}</UBadge>
</template>
