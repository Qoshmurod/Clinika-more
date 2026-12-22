<script setup lang="ts">
import type { UnreleasedResultView } from '~/types/lab'

/** Uploaded result files waiting for the lab head (only when uploads need approval in Settings). */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { formatDateTime } = useDate()

const items = ref<UnreleasedResultView[]>([])
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    items.value = await api.get<UnreleasedResultView[]>('/lab-results/unreleased')
  } finally {
    loading.value = false
  }
}
onMounted(load)
const view = (r: UnreleasedResultView) => api.openBlob(`/lab-results/${r.id}/file`, { original: true })
async function release(r: UnreleasedResultView) {
  await api.post(`/lab-results/${r.id}/release`)
  toast.add({ title: t('laboratory.uploads.released'), color: 'success', icon: 'i-lucide-badge-check' })
  await load()
}
const mine = (r: UnreleasedResultView) => !auth.isSuperAdmin && r.createdBy?.id === auth.user?.id
</script>

<template>
  <PageSection :title="t('laboratory.uploads.title')" :description="t('laboratory.uploads.hint')" icon="i-lucide-file-check">
    <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 3" :key="i" class="h-10" /></div>
    <EmptyState v-else-if="!items.length" icon="i-lucide-check-check" :title="t('laboratory.uploads.empty')" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="r in items" :key="r.id" class="flex flex-wrap items-center gap-3 py-2">
        <div class="min-w-0 flex-1">
          <p class="truncate font-medium">{{ r.title }}</p>
          <p class="truncate text-xs text-muted">
            {{ personName(r.patient, true) }} · {{ r.patient.patientCode }}<template v-if="r.ticketNumber"> · {{ r.ticketNumber }}</template> ·
            {{ r.createdBy ? `${r.createdBy.lastName} ${r.createdBy.firstName}` : '' }}, {{ formatDateTime(r.createdAt) }}
          </p>
        </div>
        <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-eye" :label="t('laboratory.uploads.view')" @click="view(r)" />
        <UTooltip :text="mine(r) ? t('laboratory.reports.notYourself') : ''">
          <UButton size="sm" color="success" icon="i-lucide-badge-check" :disabled="mine(r)" :label="t('laboratory.reports.approve')" @click="release(r)" />
        </UTooltip>
      </li>
    </ul>
  </PageSection>
</template>
