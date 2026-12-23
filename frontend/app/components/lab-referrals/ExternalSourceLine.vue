<script setup lang="ts">
import type { ExternalSource } from '~/types/referral'

/** Under a test name: the other laboratory that measured it, or that its answer is still awaited. */
const props = defineProps<{ sources: ExternalSource[]; testId: string }>()
const { t } = useI18n()
const { formatDate } = useDate()
const own = computed(() => props.sources.filter((s) => s.testId === props.testId))
const document = (s: ExternalSource) => [s.documentNumber && `№ ${s.documentNumber}`, s.documentDate && formatDate(s.documentDate)].filter(Boolean).join(', ')
</script>

<template>
  <span v-for="s in own" :key="s.referralId" class="block text-xs" :class="s.receivedAt ? 'text-muted' : 'text-warning'">
    {{ s.receivedAt ? t('referrals.doneBy', { name: s.destination }) : t('referrals.awaited', { name: s.destination, date: formatDate(s.dueOn) }) }}<template v-if="s.receivedAt && document(s)">, {{ document(s) }}</template>
  </span>
</template>
