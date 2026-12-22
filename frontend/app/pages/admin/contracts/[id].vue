<script setup lang="ts">
definePageMeta({ permissions: ['PAYMENTS_VIEW'], titleKey: 'contracts.detail' })
const { t } = useI18n()
const route = useRoute()
</script>

<template>
  <AppPage :title="t('contracts.detail')">
    <ContractDetail :id="String(route.params.id)" back-to="/admin/contracts" patient-base-path="/admin/patients" />
  </AppPage>
</template>
