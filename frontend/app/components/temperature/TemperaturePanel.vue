<script setup lang="ts">
/** Temperature log: the day's readings, a month of one device, what was missed or out of range, and the rules. */
const { t } = useI18n()
const auth = useAuthStore()
const views = computed(() => [
  { value: 'day', label: t('temperature.views.day'), icon: 'i-lucide-thermometer' },
  { value: 'month', label: t('temperature.views.month'), icon: 'i-lucide-calendar-days' },
  { value: 'problems', label: t('temperature.views.problems'), icon: 'i-lucide-triangle-alert' },
  ...(auth.can('EQUIPMENT_MANAGE') ? [{ value: 'points', label: t('temperature.views.points'), icon: 'i-lucide-settings-2' }] : []),
])
const view = ref('day')
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap gap-1">
      <UButton v-for="v in views" :key="v.value" size="sm" :icon="v.icon" :label="v.label" :color="view === v.value ? 'primary' : 'neutral'" :variant="view === v.value ? 'soft' : 'ghost'" :aria-pressed="view === v.value" @click="view = v.value" />
    </div>
    <TemperatureDayBoard v-if="view === 'day'" @setup="view = 'points'" />
    <TemperatureMonthTable v-else-if="view === 'month'" />
    <TemperatureProblems v-else-if="view === 'problems'" />
    <TemperaturePoints v-else />
  </div>
</template>
