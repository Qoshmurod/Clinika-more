<script setup lang="ts">
/** Public page behind the QR code on a lab result: shows only that the clinic issued it (no medical data). */
definePageMeta({ layout: 'auth', public: true, titleKey: 'verifyResult.title' })

interface ResultVerification {
  title: string
  issuedAt: string
  patientInitials: string
  approvedBy: string | null
  clinic: { name: string; logo: string | null; stamp: string | null }
}

const { t } = useI18n()
const api = useApi()
const { formatDateTime } = useDate()
const load = (code: string) => api.get<ResultVerification>(`/lab-results/verify/${code}`, undefined, { public: true })
</script>

<template>
  <VerificationCard
    v-slot="{ data }"
    :load="load"
    :valid-title="t('verifyResult.valid')"
    :valid-hint="(clinic) => t('verifyResult.validHint', { clinic })"
    :not-found-title="t('verifyResult.notFound')"
    :not-found-hint="t('verifyResult.notFoundHint')"
    :privacy="t('verifyResult.privacy')"
  >
    <InfoRow :label="t('verifyResult.test')" :value="data.title" />
    <InfoRow :label="t('verify.issuedAt')" :value="formatDateTime(data.issuedAt)" />
    <InfoRow :label="t('contracts.patient')" :value="data.patientInitials" />
    <InfoRow v-if="data.approvedBy" :label="t('verifyResult.approvedBy')" :value="data.approvedBy" />
  </VerificationCard>
</template>
