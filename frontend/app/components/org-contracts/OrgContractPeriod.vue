<script setup lang="ts">
import type { OrgContract } from '~/types/api'

const props = defineProps<{ contract: Pick<OrgContract, 'startDate' | 'endDate'> }>()
const { t } = useI18n()
const { formatDate } = useDate()
</script>

<template>
  <span class="tabular text-sm">
    <template v-if="props.contract.startDate && props.contract.endDate">{{ formatDate(props.contract.startDate) }} – {{ formatDate(props.contract.endDate) }}</template>
    <template v-else-if="props.contract.startDate">{{ t('orgContracts.periodFrom', { date: formatDate(props.contract.startDate) }) }}</template>
    <template v-else-if="props.contract.endDate">{{ t('orgContracts.periodTo', { date: formatDate(props.contract.endDate) }) }}</template>
    <span v-else class="text-muted">{{ t('orgContracts.noLimit') }}</span>
  </span>
</template>
