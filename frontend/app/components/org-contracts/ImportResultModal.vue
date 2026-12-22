<script setup lang="ts">
import type { ImportResult } from '~/types/api'

/** Summary of a client list upload: counts, detected columns and skipped rows (spec §6.2 ImportResult). */
const props = defineProps<{ result: ImportResult | null }>()
const open = defineModel<boolean>('open', { default: false })
const { t } = useI18n()

/** Backend returns at most this many row errors. */
const ERRORS_LIMIT = 50

const stats = computed(() => {
  const r = props.result
  if (!r) return []
  return [
    { key: 'total', value: r.total, icon: 'i-lucide-rows-3', tone: 'text-muted' },
    { key: 'created', value: r.created, icon: 'i-lucide-user-plus', tone: 'text-success' },
    { key: 'linked', value: r.linked, icon: 'i-lucide-link', tone: 'text-primary' },
    { key: 'alreadyInList', value: r.alreadyInList, icon: 'i-lucide-user-check', tone: 'text-info' },
    { key: 'skipped', value: r.skipped, icon: 'i-lucide-circle-slash', tone: r.skipped ? 'text-warning' : 'text-muted' },
  ]
})
const columns = computed(() => Object.entries(props.result?.columns ?? {}))
</script>

<template>
  <UModal v-model:open="open" :title="t('orgContracts.import.title')" :ui="{ content: 'sm:max-w-2xl' }">
    <template #body>
      <div v-if="props.result" class="space-y-5">
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div v-for="s in stats" :key="s.key" class="rounded-lg border border-default p-3 text-center">
            <UIcon :name="s.icon" class="size-5" :class="s.tone" />
            <p class="mt-1 text-2xl font-semibold tabular text-highlighted">{{ s.value }}</p>
            <p class="text-xs text-muted">{{ t(`orgContracts.import.${s.key}`) }}</p>
          </div>
        </div>
        <div v-if="columns.length">
          <p class="mb-2 text-sm font-medium text-highlighted">{{ t('orgContracts.import.columns') }}</p>
          <div class="flex flex-wrap gap-2">
            <UBadge v-for="[field, header] in columns" :key="field" color="neutral" variant="soft">
              {{ t(`orgContracts.fields.${field}`) }}: <span class="font-mono">{{ header }}</span>
            </UBadge>
          </div>
        </div>
        <div v-if="props.result.errors.length">
          <p class="mb-2 text-sm font-medium text-highlighted">{{ t('orgContracts.import.errors') }}</p>
          <ul class="max-h-60 divide-y divide-default overflow-y-auto rounded-lg border border-default text-sm">
            <li v-for="e in props.result.errors" :key="e.row" class="flex gap-3 px-3 py-2">
              <span class="w-20 shrink-0 tabular text-muted">{{ t('orgContracts.import.row', { n: e.row }) }}</span>
              <span>{{ e.message }}</span>
            </li>
          </ul>
          <p v-if="props.result.errors.length >= ERRORS_LIMIT" class="mt-1 text-xs text-muted">{{ t('orgContracts.import.errorsLimited', { n: ERRORS_LIMIT }) }}</p>
        </div>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end">
        <UButton :label="t('orgContracts.close')" @click="open = false" />
      </div>
    </template>
  </UModal>
</template>
