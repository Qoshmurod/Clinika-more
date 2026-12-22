<script setup lang="ts">
import { ALL_BRANCHES } from '~/stores/branch'

/** Sidebar: the head office picks a branch, branch employees see the name of theirs. Hidden with a single branch. */
const props = defineProps<{ collapsed?: boolean }>()
const store = useBranchStore()
const { t } = useI18n()

const items = computed(() => [
  { value: ALL_BRANCHES, label: t('branches.all'), icon: 'i-lucide-network' },
  ...store.active.map((b) => ({ value: b.id, label: b.name, icon: 'i-lucide-hospital' })),
])
const label = computed(() => store.current?.name ?? t('branches.all'))
</script>

<template>
  <USelectMenu
    v-if="store.canSwitch"
    :model-value="store.selected"
    :items="items"
    value-key="value"
    :icon="props.collapsed ? undefined : store.isAll ? 'i-lucide-network' : 'i-lucide-hospital'"
    :search-input="items.length > 8 ? { placeholder: t('common.search') } : false"
    :aria-label="t('branches.branch')"
    :title="label"
    class="w-full"
    :ui="{ content: 'min-w-56' }"
    @update:model-value="store.choose"
  >
    <template v-if="props.collapsed" #default><UIcon :name="store.isAll ? 'i-lucide-network' : 'i-lucide-hospital'" class="size-5" /></template>
  </USelectMenu>
  <p v-else-if="store.current && !store.current.isMain && !props.collapsed" class="flex items-center gap-2 px-2.5 text-sm text-muted">
    <UIcon name="i-lucide-hospital" class="size-4 shrink-0" /><span class="truncate">{{ label }}</span>
  </p>
</template>
