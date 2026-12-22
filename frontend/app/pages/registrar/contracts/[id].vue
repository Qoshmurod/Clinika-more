<script setup lang="ts">
definePageMeta({ permissions: ['PAYMENTS_VIEW'], titleKey: 'contracts.detail' })
const { t } = useI18n()
const route = useRoute()
</script>

<template>
  <AppPage :title="t('contracts.detail')">
    <ContractDetail :id="String(route.params.id)" back-to="/registrar/contracts" patient-base-path="/registrar/patients" />
  </AppPage>
</template>
