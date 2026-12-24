<script setup lang="ts">
definePageMeta({ permissions: ['PAYMENTS_VIEW'], titleKey: 'nav.payments' })
const { t } = useI18n()
</script>

<template>
  <AppPage :title="t('nav.payments')">
    <template #actions><ReceiptValidityButton /></template>
    <PaymentsList exportable />
  </AppPage>
</template>
