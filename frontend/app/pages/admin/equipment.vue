<script setup lang="ts">
definePageMeta({ permissions: ['EQUIPMENT_VIEW', 'EQUIPMENT_MANAGE', 'TEMPERATURE_ENTER', 'QC_ENTER', 'QC_MANAGE'], titleKey: 'nav.equipment' })
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const branches = useBranchStore()
const canDevices = auth.can('EQUIPMENT_VIEW', 'EQUIPMENT_MANAGE')
const tabs = computed(() =>
  [
    { value: 'devices', label: t('equipment.tabs.devices'), icon: 'i-lucide-microscope', show: canDevices || auth.can('QC_ENTER', 'QC_MANAGE') },
    { value: 'temperature', label: t('equipment.tabs.temperature'), icon: 'i-lucide-thermometer', show: canDevices || auth.can('TEMPERATURE_ENTER') },
    { value: 'qc', label: t('equipment.tabs.qc'), icon: 'i-lucide-target', show: canDevices || auth.can('QC_ENTER', 'QC_MANAGE') },
  ].filter((x) => x.show),
)
const tab = computed({
  get: () => tabs.value.find((x) => x.value === route.query.tab)?.value ?? tabs.value[0]!.value,
  set: (v: string) => void router.replace({ query: { ...route.query, tab: v } }),
})
</script>

<template>
  <AppPage :title="t('nav.equipment')" :description="t('equipment.subtitle')">
    <UTabs v-model="tab" :items="tabs" :content="false" class="mb-4" />
    <EquipmentPanel v-if="tab === 'devices'" />
    <BranchPrompt v-else-if="tab === 'temperature' && branches.isAll" />
    <TemperaturePanel v-else-if="tab === 'temperature'" />
    <QcPanel v-else />
  </AppPage>
</template>
