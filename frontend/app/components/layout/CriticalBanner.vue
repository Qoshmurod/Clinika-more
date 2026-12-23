<script setup lang="ts">
/** Red strip for the people responsible for critical results; it stays until each one is acknowledged. */
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { on, onReconnect } = useRealtime()

const count = ref(0)
async function load() {
  try {
    count.value = (await api.get<{ count: number }>('/lab-critical-alerts/open-count')).count
  } catch {
    // keeps the last known number; the next event or the timer asks again
  }
}
on('lab:critical', (e) => {
  if (e.raised) toast.add({ title: t('critical.raised'), color: 'error', icon: 'i-lucide-siren', duration: 15_000 })
  void load()
})
onReconnect(() => void load())
useIntervalFn(load, 5 * 60 * 1000)
onMounted(load)
</script>

<template>
  <div v-if="count" role="alert" class="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-error/15 px-4 py-1.5 text-sm text-error">
    <UIcon name="i-lucide-siren" class="size-4" />
    <span class="font-medium">{{ t('critical.banner', { n: count }) }}</span>
    <UButton size="xs" color="error" variant="outline" to="/admin/laboratory?tab=critical" :label="t('critical.open')" />
  </div>
</template>
