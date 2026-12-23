<script setup lang="ts">
definePageMeta({
  roles: ['DOCTOR'],
  permissions: ['SAMPLES_VIEW', 'SAMPLES_MANAGE', 'LAB_DISPOSALS_ENTER', 'LAB_REFERRALS_MANAGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE', 'LAB_TESTS_MANAGE', 'LAB_RESULTS_MANAGE', 'LAB_CRITICAL_ACKNOWLEDGE'],
  titleKey: 'nav.laboratory',
})
const { t } = useI18n()
const auth = useAuthStore()
const branches = useBranchStore()
/** Journals of one laboratory: until a branch is chosen, ask for it. */
const ONE_BRANCH = ['runs', 'referrals', 'disposals']
const route = useRoute()
const router = useRouter()

const isDoctor = computed(() => auth.hasRole('DOCTOR'))
const all = computed(() => [
  { value: 'samples', label: 'laboratory.tabs.samples', icon: 'i-lucide-test-tubes', show: isDoctor.value || auth.can('SAMPLES_VIEW', 'SAMPLES_MANAGE', 'LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE') },
  { value: 'acts', label: 'laboratory.tabs.acts', icon: 'i-lucide-clipboard-pen', show: auth.can('SAMPLES_VIEW', 'SAMPLES_MANAGE', 'LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE') },
  { value: 'protocols', label: 'laboratory.tabs.protocols', icon: 'i-lucide-file-badge', show: auth.can('LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE', 'LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE') },
  { value: 'reports', label: 'laboratory.tabs.reports', icon: 'i-lucide-clipboard-list', show: isDoctor.value || auth.can('LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE', 'LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE') },
  { value: 'critical', label: 'laboratory.tabs.critical', icon: 'i-lucide-siren', show: isDoctor.value || auth.can('LAB_CRITICAL_ACKNOWLEDGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE') },
  { value: 'runs', label: 'laboratory.tabs.runs', icon: 'i-lucide-grid-3x3', show: auth.can('LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE') },
  { value: 'referrals', label: 'laboratory.tabs.referrals', icon: 'i-lucide-send', show: auth.can('LAB_REFERRALS_MANAGE', 'SAMPLES_VIEW', 'SAMPLES_MANAGE') },
  { value: 'disposals', label: 'laboratory.tabs.disposals', icon: 'i-lucide-biohazard', show: auth.can('LAB_DISPOSALS_ENTER', 'SAMPLES_VIEW', 'SAMPLES_MANAGE') },
  { value: 'uploads', label: 'laboratory.tabs.uploads', icon: 'i-lucide-file-check', show: auth.can('LAB_REPORTS_APPROVE') },
  { value: 'tests', label: 'laboratory.tabs.tests', icon: 'i-lucide-list', show: auth.can('LAB_TESTS_MANAGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE') },
  { value: 'workload', label: 'laboratory.tabs.workload', icon: 'i-lucide-users', show: auth.can('LAB_REPORTS_APPROVE', 'SAMPLES_MANAGE', 'REPORTS_DAILY', 'REPORTS_MONTHLY') },
])
const tabs = computed(() => all.value.filter((x) => x.show).map((x) => ({ value: x.value, label: t(x.label), icon: x.icon })))
const tab = computed({
  get: () => (tabs.value.some((x) => x.value === route.query.tab) ? String(route.query.tab) : (tabs.value[0]?.value ?? 'samples')),
  set: (v: string) => void router.replace({ query: { ...route.query, tab: v } }),
})
</script>

<template>
  <AppPage :title="t('nav.laboratory')" :description="t('laboratory.subtitle')">
    <UTabs v-model="tab" :items="tabs" :content="false" class="mb-4" :ui="{ list: 'overflow-x-auto', trigger: 'shrink-0' }" />
    <BranchPrompt v-if="branches.isAll && ONE_BRANCH.includes(tab)" />
    <SamplesPanel v-else-if="tab === 'samples'" />
    <SamplingActsPanel v-else-if="tab === 'acts'" />
    <TestProtocolsPanel v-else-if="tab === 'protocols'" />
    <LabReportsPanel v-else-if="tab === 'reports'" />
    <LabCriticalAlerts v-else-if="tab === 'critical'" />
    <LabRunsPanel v-else-if="tab === 'runs'" />
    <LabReferrals v-else-if="tab === 'referrals'" />
    <LabDisposals v-else-if="tab === 'disposals'" />
    <UnreleasedUploads v-else-if="tab === 'uploads'" />
    <LabTestsCatalog v-else-if="tab === 'tests'" />
    <WorkloadPanel v-else-if="tab === 'workload'" />
  </AppPage>
</template>
