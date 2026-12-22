<script setup lang="ts">
/** Public page behind the QR code on a test protocol: what to compare the paper with, without the results. */
definePageMeta({ layout: 'auth', public: true, titleKey: 'verifyProtocol.title' })

interface ProtocolVerification {
  protocolNumber: string
  issuedAt: string
  organization: string
  sampleName: string
  approvedBy: string | null
  clinic: { name: string; logo: string | null; stamp: string | null }
}

const { t } = useI18n()
const api = useApi()
const { formatDateTime } = useDate()
const load = (code: string) => api.get<ProtocolVerification>(`/test-protocols/verify/${code}`, undefined, { public: true })
</script>

<template>
  <VerificationCard
    v-slot="{ data }"
    :load="load"
    :valid-title="t('verifyProtocol.valid')"
    :valid-hint="(clinic) => t('verifyProtocol.validHint', { clinic })"
    :not-found-title="t('verifyProtocol.notFound')"
    :not-found-hint="t('verifyProtocol.notFoundHint')"
    :privacy="t('verifyProtocol.privacy')"
  >
    <InfoRow :label="t('verifyProtocol.number')" :value="data.protocolNumber" />
    <InfoRow :label="t('verify.issuedAt')" :value="formatDateTime(data.issuedAt)" />
    <InfoRow :label="t('laboratory.acts.organization')" :value="data.organization" />
    <InfoRow :label="t('laboratory.acts.sampleName')" :value="data.sampleName" />
    <InfoRow v-if="data.approvedBy" :label="t('verifyResult.approvedBy')" :value="data.approvedBy" />
  </VerificationCard>
</template>
