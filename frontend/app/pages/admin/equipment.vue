<script setup lang="ts">
definePageMeta({ permissions: ['EQUIPMENT_VIEW', 'EQUIPMENT_MANAGE', 'QC_ENTER', 'QC_MANAGE'], titleKey: 'nav.equipment' })
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const tabs = computed(() => [
  { value: 'devices', label: t('equipment.tabs.devices'), icon: 'i-lucide-microscope' },
  { value: 'qc', label: t('equipment.tabs.qc'), icon: 'i-lucide-target' },
])
const tab = computed({
  get: () => (route.query.tab === 'qc' ? 'qc' : 'devices'),
  set: (v: string) => void router.replace({ query: { ...route.query, tab: v } }),
})
</script>

<template>
  <AppPage :title="t('nav.equipment')" :description="t('equipment.subtitle')">
    <UTabs v-model="tab" :items="tabs" :content="false" class="mb-4" />
    <EquipmentPanel v-if="tab === 'devices'" />
    <QcPanel v-else />
  </AppPage>
</template>
