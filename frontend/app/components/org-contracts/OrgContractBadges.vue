<script setup lang="ts">
import type { OrgContractRef } from '~/types/api'

/** Patient badge: organization contracts the patient is listed on (spec §6.5). */
const props = defineProps<{ contracts?: OrgContractRef[] | null; linked?: boolean }>()
const auth = useAuthStore()
const NuxtLink = resolveComponent('NuxtLink')
const link = computed(() => props.linked && auth.can('CONTRACTS_VIEW'))
</script>

<template>
  <span v-if="props.contracts?.length" class="inline-flex flex-wrap gap-1">
    <component
      :is="link ? NuxtLink : 'span'"
      v-for="c in props.contracts"
      :key="c.id"
      v-bind="link ? { to: `/admin/org-contracts/${c.id}` } : {}"
      @click="link ? $event.stopPropagation() : undefined"
    >
      <UBadge
        size="sm"
        color="info"
        variant="soft"
        icon="i-lucide-building-2"
        class="font-mono"
        :title="c.organization ?? c.contractNumber"
      >
        {{ c.contractNumber }}
      </UBadge>
    </component>
  </span>
</template>
