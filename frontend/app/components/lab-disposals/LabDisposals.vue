<script setup lang="ts">
import type { DisposalState, DisposalView } from '~/types/disposal'

/** Disposal log: what was made harmless, how, when and by whom; the second person confirms here. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const { confirm } = useConfirm()
const { formatDateTime } = useDate()

const LIMIT = 50
const STATES: DisposalState[] = ['WAITING', 'DONE', 'CANCELLED']
const stateColor = { WAITING: 'warning', DONE: 'success', CANCELLED: 'neutral' } as const
const filter = reactive({ state: 'ALL', search: '', dateFrom: '', dateTo: '' })
const stateItems = computed(() => [{ value: 'ALL', label: t('common.all') }, ...STATES.map((value) => ({ value, label: t(`disposals.state.${value}`) }))])
const query = () => ({ state: filter.state === 'ALL' ? undefined : filter.state, search: filter.search || undefined, dateFrom: filter.dateFrom || undefined, dateTo: filter.dateTo || undefined })
const canEnter = computed(() => auth.can('LAB_DISPOSALS_ENTER'))
const page = ref(1)
const total = ref(0)
const items = ref<DisposalView[]>([])
const loading = ref(false)
const createOpen = ref(false)

let request = 0
async function load() {
  const current = ++request
  loading.value = true
  try {
    const res = await api.list<DisposalView>('/lab-disposals', { ...query(), page: page.value, limit: LIMIT })
    if (current !== request) return
    items.value = res.data
    total.value = res.meta?.total ?? res.data.length
  } finally {
    if (current === request) loading.value = false
  }
}
onMounted(load)
watch(page, load)
watchDebounced(filter, () => {
  if (page.value === 1) void load()
  else page.value = 1
}, { debounce: 300 })

const exporting = ref(false)
async function exportXlsx() {
  exporting.value = true
  try {
    await api.download('/lab-disposals/export', query(), 'yoq-qilish-jurnali.xlsx')
  } finally {
    exporting.value = false
  }
}

const who = (u: DisposalView['createdBy']) => (u ? `${u.lastName} ${u.firstName}` : '—')
const itemText = (i: DisposalView['items'][number]) => [i.kind !== 'SAMPLE' && t(`disposals.kind.${i.kind}`), i.sample && `${i.sample.barcode} (${i.sample.sampleType})`, i.name, i.quantity].filter(Boolean).join(', ')
const isOwn = (d: DisposalView) => d.createdBy?.id === auth.user?.id

async function confirmEntry(d: DisposalView) {
  const r = await confirm({ title: t('disposals.confirmTitle', { n: d.number }), description: t('disposals.confirmHint'), confirmLabel: t('common.confirm') })
  if (!r.confirmed) return
  await api.post(`/lab-disposals/${d.id}/confirm`)
  await load()
}
async function cancelEntry(d: DisposalView) {
  const r = await confirm({ title: t('disposals.cancelTitle', { n: d.number }), description: t('disposals.cancelHint'), color: 'error', inputLabel: t('common.reason'), inputRequired: true, inputMinLength: 2, inputMaxLength: 500, confirmLabel: t('disposals.cancel') })
  if (!r.confirmed) return
  await api.post(`/lab-disposals/${d.id}/cancel`, { reason: r.value })
  await load()
}
</script>

<template>
  <PageSection :title="t('laboratory.tabs.disposals')" :description="t('disposals.hint')" icon="i-lucide-biohazard">
    <template #actions>
      <UInput v-model="filter.search" size="sm" icon="i-lucide-search" :placeholder="t('disposals.search')" />
      <UInput v-model="filter.dateFrom" type="date" size="sm" :aria-label="t('common.dateFrom')" />
      <UInput v-model="filter.dateTo" type="date" size="sm" :aria-label="t('common.dateTo')" />
      <USelect v-model="filter.state" size="sm" :items="stateItems" icon="i-lucide-filter" class="min-w-44" />
      <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-download" :loading="exporting" label="Excel" @click="exportXlsx" />
      <UButton v-if="canEnter" size="sm" icon="i-lucide-plus" :label="t('disposals.create')" @click="createOpen = true" />
    </template>
    <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-14" /></div>
    <EmptyState v-else-if="!items.length" icon="i-lucide-biohazard" :title="t('disposals.empty')" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="d in items" :key="d.id" class="flex flex-wrap items-start gap-3 py-3 text-sm" :class="{ 'opacity-60': d.state === 'CANCELLED' }">
        <span class="w-32 shrink-0"><span class="block font-semibold">№ {{ d.number }}</span><span class="text-xs text-muted">{{ formatDateTime(d.disposedAt) }}</span></span>
        <div class="min-w-60 flex-1 space-y-1">
          <p class="font-medium">{{ [d.method, d.conditions, d.equipment?.name].filter(Boolean).join(', ') }}</p>
          <p class="flex flex-wrap gap-1"><UBadge v-for="i in d.items" :key="i.id" color="neutral" variant="subtle" class="whitespace-normal" :label="itemText(i)" /></p>
          <p class="text-xs text-muted">
            {{ t('disposals.by', { name: d.performedBy ?? who(d.createdBy) }) }}<template v-if="d.performedBy"> ({{ t('disposals.writtenBy', { name: who(d.createdBy) }) }})</template>
            <template v-if="d.confirmedAt"> · {{ t('disposals.confirmedBy', { name: who(d.confirmedBy) }) }}, {{ formatDateTime(d.confirmedAt) }}</template>
            <template v-if="d.note"> · {{ d.note }}</template>
          </p>
          <p v-if="d.cancelReason" class="text-xs text-error">{{ formatDateTime(d.cancelledAt) }}, {{ who(d.cancelledBy) }}: {{ d.cancelReason }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <UBadge :color="stateColor[d.state]" variant="subtle" :label="t(`disposals.state.${d.state}`)" />
          <template v-if="canEnter && d.state !== 'CANCELLED'">
            <UTooltip v-if="d.state === 'WAITING'" :text="isOwn(d) ? t('disposals.notYourself') : ''">
              <UButton size="xs" icon="i-lucide-check-check" :disabled="isOwn(d)" :label="t('common.confirm')" @click="confirmEntry(d)" />
            </UTooltip>
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-undo-2" :aria-label="t('disposals.cancel')" @click="cancelEntry(d)" />
          </template>
        </div>
      </li>
    </ul>
    <UPagination v-if="total > LIMIT" v-model:page="page" :total="total" :items-per-page="LIMIT" class="mt-3" />
    <DisposalModal v-model:open="createOpen" @saved="load" />
  </PageSection>
</template>
