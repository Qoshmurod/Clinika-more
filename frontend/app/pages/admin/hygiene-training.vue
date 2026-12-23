<script setup lang="ts">
definePageMeta({ permissions: ['HYGIENE_TRAINING_MANAGE', 'HYGIENE_TRAINING_APPROVE'], titleKey: 'nav.hygieneTraining', branchRequired: true })
const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const tabs = computed(() => [
  { value: 'groups', label: t('hygiene.tabs.groups'), icon: 'i-lucide-users' },
  { value: 'certificates', label: t('hygiene.tabs.certificates'), icon: 'i-lucide-award' },
  { value: 'programs', label: t('hygiene.tabs.programs'), icon: 'i-lucide-book-open' },
])
const tab = computed({
  get: () => (tabs.value.some((x) => x.value === route.query.tab) ? String(route.query.tab) : 'groups'),
  set: (v: string) => void router.replace({ query: { ...route.query, tab: v } }),
})
</script>

<template>
  <AppPage :title="t('nav.hygieneTraining')" :description="t('hygiene.subtitle')">
    <UTabs v-model="tab" :items="tabs" :content="false" class="mb-4" :ui="{ list: 'overflow-x-auto', trigger: 'shrink-0' }" />
    <HygieneGroups v-if="tab === 'groups'" />
    <HygieneCertificates v-else-if="tab === 'certificates'" />
    <HygienePrograms v-else />
  </AppPage>
</template>
