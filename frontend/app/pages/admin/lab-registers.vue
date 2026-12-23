<script setup lang="ts">
definePageMeta({ permissions: ['LAB_FINDINGS_MANAGE', 'LAB_JOURNALS_VIEW'], titleKey: 'nav.labRegisters' })
const { t } = useI18n()
const auth = useAuthStore()
const branches = useBranchStore()
const route = useRoute()
const router = useRouter()

const tabs = computed(() =>
  [
    { value: 'findings', label: t('registers.tabs.findings'), icon: 'i-lucide-siren', show: auth.can('LAB_FINDINGS_MANAGE') },
    { value: 'journals', label: t('registers.tabs.journals'), icon: 'i-lucide-notebook-text', show: auth.can('LAB_JOURNALS_VIEW') },
    { value: 'statistics', label: t('registers.tabs.statistics'), icon: 'i-lucide-chart-column', show: auth.can('LAB_JOURNALS_VIEW') },
  ].filter((x) => x.show),
)
const tab = computed({
  get: () => (tabs.value.some((x) => x.value === route.query.tab) ? String(route.query.tab) : (tabs.value[0]?.value ?? 'findings')),
  set: (v: string) => void router.replace({ query: { ...route.query, tab: v } }),
})
</script>

<template>
  <AppPage :title="t('nav.labRegisters')" :description="t('registers.subtitle')">
    <UTabs v-model="tab" :items="tabs" :content="false" class="mb-4" :ui="{ list: 'overflow-x-auto', trigger: 'shrink-0' }" />
    <LabFindings v-if="tab === 'findings'" />
    <BranchPrompt v-else-if="tab === 'journals' && branches.isAll" />
    <LabJournals v-else-if="tab === 'journals'" />
    <LabStatisticsPanel v-else />
  </AppPage>
</template>
