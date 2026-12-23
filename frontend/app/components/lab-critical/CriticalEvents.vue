<script setup lang="ts">
import type { CriticalEvent } from '~/types/critical'

/** Who was told about a critical result and who acknowledged it, oldest first. */
defineProps<{ events: CriticalEvent[] }>()
const { t } = useI18n()
const { formatDateTime } = useDate()
const icon = { TELEGRAM: 'i-lucide-message-circle', INFORMED: 'i-lucide-phone', ACKNOWLEDGED: 'i-lucide-check-check' } as const
const person = (e: CriticalEvent) => (e.createdBy ? `${e.createdBy.lastName} ${e.createdBy.firstName}` : '')
const line = (e: CriticalEvent) =>
  [t(`critical.event.${e.kind}`, { name: e.kind === 'INFORMED' ? e.recipient : person(e) }), formatDateTime(e.happenedAt), e.channel, e.note, e.kind === 'INFORMED' && person(e)].filter(Boolean).join(' · ')
</script>

<template>
  <ul v-if="events.length" class="space-y-0.5">
    <li v-for="e in events" :key="e.id" class="flex items-center gap-1 text-xs">
      <UIcon :name="icon[e.kind]" class="size-3.5 shrink-0 text-muted" />
      <span>{{ line(e) }}</span>
    </li>
  </ul>
</template>
