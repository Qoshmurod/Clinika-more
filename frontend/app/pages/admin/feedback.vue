<script setup lang="ts">
definePageMeta({ permissions: ['FEEDBACK_VIEW'], titleKey: 'nav.feedback' })

interface FeedbackView {
  id: string
  rating: number
  comment: string | null
  resultTitle: string | null
  patient: { id: string; patientCode: string; firstName: string; lastName: string } | null
  ratedAt: string
}
interface FeedbackSummary {
  asked: number
  rated: number
  average: number | null
  distribution: number[]
  withComment: number
}

const { t } = useI18n()
const api = useApi()
const { isoDate, formatDateTime } = useDate()
const range = reactive({ dateFrom: isoDate(new Date(Date.now() - 29 * 86_400_000)), dateTo: isoDate() })
const rating = ref<string | undefined>()
const withComment = ref(false)
const items = ref<FeedbackView[]>([])
const summary = ref<FeedbackSummary | null>(null)
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    const q = { ...range, rating: rating.value, withComment: withComment.value ? 1 : undefined }
    const [list, sum] = await Promise.all([api.get<FeedbackView[]>('/patient-feedback', { ...q, limit: 100 }), api.get<FeedbackSummary>('/patient-feedback/summary', { ...range })])
    items.value = list
    summary.value = sum
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch([range, rating, withComment], load, { deep: true })
const ratingItems = [5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: '★'.repeat(n) }))
const maxCount = computed(() => Math.max(1, ...(summary.value?.distribution ?? [0])))
</script>

<template>
  <AppPage :title="t('nav.feedback')" :description="t('feedback.subtitle')">
    <div class="mb-4 grid gap-3 sm:grid-cols-4">
      <StatCard :label="t('feedback.average')" :value="summary?.average !== null && summary?.average !== undefined ? summary.average.toFixed(1) : '—'" icon="i-lucide-star" color="warning" :loading="!summary" />
      <StatCard :label="t('feedback.rated')" :value="summary ? `${summary.rated} / ${summary.asked}` : '—'" icon="i-lucide-message-circle" :loading="!summary" />
      <StatCard :label="t('feedback.low')" :value="summary ? (summary.distribution[0] ?? 0) + (summary.distribution[1] ?? 0) : '—'" icon="i-lucide-thumbs-down" color="error" :loading="!summary" />
      <StatCard :label="t('feedback.comments')" :value="summary?.withComment ?? '—'" icon="i-lucide-text" color="neutral" :loading="!summary" />
    </div>
    <div class="mb-4 grid gap-4 lg:grid-cols-[320px_1fr]">
      <PageSection :title="t('feedback.distribution')">
        <div v-for="n in [5, 4, 3, 2, 1]" :key="n" class="mb-1.5 flex items-center gap-2 text-sm">
          <span class="w-20 shrink-0 text-warning">{{ '★'.repeat(n) }}</span>
          <div class="h-2 flex-1 rounded bg-elevated">
            <div class="h-2 rounded" :class="n <= 2 ? 'bg-error' : n === 3 ? 'bg-warning' : 'bg-success'" :style="{ width: `${((summary?.distribution[n - 1] ?? 0) / maxCount) * 100}%` }" />
          </div>
          <span class="w-8 text-right tabular">{{ summary?.distribution[n - 1] ?? 0 }}</span>
        </div>
      </PageSection>
      <PageSection :title="t('feedback.list')">
        <template #actions>
          <FilterSelect v-model="rating" :items="ratingItems" icon="i-lucide-star" />
          <USwitch v-model="withComment" :label="t('feedback.onlyComments')" />
          <UInput v-model="range.dateFrom" type="date" size="sm" />
          <UInput v-model="range.dateTo" type="date" size="sm" />
        </template>
        <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-10" /></div>
        <EmptyState v-else-if="!items.length" icon="i-lucide-star" :title="t('feedback.empty')" :description="t('feedback.emptyHint')" compact />
        <ul v-else class="divide-y divide-default">
          <li v-for="f in items" :key="f.id" class="py-2">
            <p class="text-sm">
              <span :class="f.rating <= 2 ? 'text-error' : 'text-warning'">{{ '★'.repeat(f.rating) }}<span class="text-muted">{{ '☆'.repeat(5 - f.rating) }}</span></span>
              <span class="ml-2 font-medium">{{ f.patient ? `${f.patient.lastName} ${f.patient.firstName}` : '—' }}</span>
              <span v-if="f.patient" class="ml-1 text-xs text-muted">{{ f.patient.patientCode }}</span>
              <span class="ml-2 text-xs text-muted">{{ f.resultTitle }} · {{ formatDateTime(f.ratedAt) }}</span>
            </p>
            <p v-if="f.comment" class="mt-1 text-sm">{{ f.comment }}</p>
          </li>
        </ul>
      </PageSection>
    </div>
  </AppPage>
</template>
