<script setup lang="ts">
import type { PermissionCode } from '~/types/api'

definePageMeta({
  permissions: ['ANALYZER_COUNTS_ENTER', 'CONTROL_REPORTS_VIEW', 'REAGENT_NORMS_MANAGE', 'INVENTORY_COUNT', 'REAGENT_WRITEOFF_APPROVE', 'EQUIPMENT_MANAGE', 'REAGENTS_STOCK', 'CONTROL_RUNS_ENTER'],
  branchRequired: true,
  titleKey: 'nav.labControl',
})
const { t } = useI18n()
const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

const all: { value: string; label: string; icon: string; perms: PermissionCode[] }[] = [
  { value: 'counts', label: 'labControl.tabs.counts', icon: 'i-lucide-gauge', perms: ['ANALYZER_COUNTS_ENTER', 'EQUIPMENT_MANAGE', 'CONTROL_REPORTS_VIEW'] },
  { value: 'reconciliation', label: 'labControl.tabs.reconciliation', icon: 'i-lucide-scale', perms: ['CONTROL_REPORTS_VIEW'] },
  { value: 'usage', label: 'labControl.tabs.usage', icon: 'i-lucide-flask-conical', perms: ['CONTROL_REPORTS_VIEW', 'REAGENT_NORMS_MANAGE'] },
  { value: 'stages', label: 'labControl.tabs.stages', icon: 'i-lucide-list-ordered', perms: ['CONTROL_RUNS_ENTER', 'CONTROL_REPORTS_VIEW'] },
  { value: 'controls', label: 'labControl.tabs.controls', icon: 'i-lucide-test-tubes', perms: ['CONTROL_RUNS_ENTER', 'CONTROL_REPORTS_VIEW'] },
  { value: 'balance', label: 'labControl.tabs.balance', icon: 'i-lucide-sheet', perms: ['CONTROL_REPORTS_VIEW'] },
  { value: 'staff', label: 'labControl.tabs.staff', icon: 'i-lucide-users', perms: ['CONTROL_REPORTS_VIEW'] },
  { value: 'inventory', label: 'labControl.tabs.inventory', icon: 'i-lucide-clipboard-list', perms: ['INVENTORY_COUNT', 'CONTROL_REPORTS_VIEW'] },
  { value: 'writeoffs', label: 'labControl.tabs.writeoffs', icon: 'i-lucide-trash-2', perms: ['REAGENTS_STOCK', 'REAGENT_WRITEOFF_APPROVE', 'CONTROL_REPORTS_VIEW'] },
]
const tabs = computed(() => all.filter((x) => auth.can(...x.perms)).map((x) => ({ value: x.value, label: t(x.label), icon: x.icon })))
const tab = computed({
  get: () => (tabs.value.some((x) => x.value === route.query.tab) ? String(route.query.tab) : (tabs.value[0]?.value ?? 'counts')),
  set: (v: string) => void router.replace({ query: { ...route.query, tab: v } }),
})
</script>

<template>
  <AppPage :title="t('nav.labControl')" :description="t('labControl.subtitle')">
    <!-- Nine tabs do not fit a laptop: scroll them instead of cutting the names -->
    <UTabs v-model="tab" :items="tabs" :content="false" class="mb-4" :ui="{ list: 'overflow-x-auto', trigger: 'shrink-0 grow' }" />
    <AnalyzerCounts v-if="tab === 'counts'" />
    <AnalyzerReconciliation v-else-if="tab === 'reconciliation'" />
    <ReagentUsage v-else-if="tab === 'usage'" />
    <StageStops v-else-if="tab === 'stages'" />
    <ControlRuns v-else-if="tab === 'controls'" />
    <ReagentBalance v-else-if="tab === 'balance'" />
    <StaffUsage v-else-if="tab === 'staff'" />
    <ReagentInventories v-else-if="tab === 'inventory'" />
    <ReagentWriteoffs v-else-if="tab === 'writeoffs'" />
  </AppPage>
</template>
