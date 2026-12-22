<script setup lang="ts">
definePageMeta({ permissions: ['PAYMENTS_VIEW'], titleKey: 'nav.contracts' })
const { t } = useI18n()
</script>

<template>
  <AppPage :title="t('nav.contracts')" :description="t('contracts.subtitle')">
    <ContractsList base-path="/registrar/contracts" />
  </AppPage>
</template>
