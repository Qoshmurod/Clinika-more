<script setup lang="ts">
import type { ReferralView } from '~/types/referral'

/** Samples at another laboratory: open ones first by due day, overdue in red, then the answers that came. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDate, formatDateTime } = useDate()

const LIMIT = 50
const STATES = ['SENT', 'OVERDUE', 'RECEIVED', 'CANCELLED'] as const
const stateColor = { SENT: 'info', RECEIVED: 'success', CANCELLED: 'neutral' } as const
const filter = reactive({ state: 'ALL', search: '', dateFrom: '', dateTo: '' })
const stateItems = computed(() => [{ value: 'ALL', label: t('common.all') }, ...STATES.map((value) => ({ value, label: t(`referrals.state.${value}`) }))])
const query = () => ({ state: filter.state === 'ALL' ? undefined : filter.state, search: filter.search || undefined, dateFrom: filter.dateFrom || undefined, dateTo: filter.dateTo || undefined })
const canManage = computed(() => auth.can('LAB_REFERRALS_MANAGE'))
const page = ref(1)
const total = ref(0)
const items = ref<ReferralView[]>([])
const summary = ref<{ sent: number; overdue: number } | null>(null)
const loading = ref(false)
const sendOpen = ref(false)

let request = 0
async function load() {
  const current = ++request
  loading.value = true
  try {
    const [res, sum] = await Promise.all([api.list<ReferralView>('/lab-referrals', { ...query(), page: page.value, limit: LIMIT }), api.get<{ sent: number; overdue: number }>('/lab-referrals/summary')])
    if (current !== request) return
    items.value = res.data
    total.value = res.meta?.total ?? res.data.length
    summary.value = sum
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
const toggle = (state: string) => (filter.state = filter.state === state ? 'ALL' : state)

const exporting = ref(false)
async function exportXlsx() {
  exporting.value = true
  try {
    await api.download('/lab-referrals/export', query(), 'yuborilgan-namunalar.xlsx')
  } finally {
    exporting.value = false
  }
}
const who = (u: ReferralView['sentBy']) => (u ? `${u.lastName} ${u.firstName}` : '—')
const documentOf = (r: ReferralView) => [r.documentNumber && `№ ${r.documentNumber}`, r.documentDate && formatDate(r.documentDate)].filter(Boolean).join(', ')

// ---- the answer, or a new due day ----
const target = ref<ReferralView | null>(null)
const receiveOpen = ref(false)
const dueOpen = ref(false)
const saving = ref(false)
const answer = reactive({ receivedAt: '', documentNumber: '', documentDate: '', sampleReturned: false, note: '' })
const dueOn = ref('')
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
function receive(r: ReferralView) {
  target.value = r
  Object.assign(answer, { receivedAt: local(r.receivedAt ? new Date(r.receivedAt) : new Date()), documentNumber: r.documentNumber ?? '', documentDate: r.documentDate ?? '', sampleReturned: r.sampleReturned, note: r.note ?? '' })
  receiveOpen.value = true
}
function postpone(r: ReferralView) {
  target.value = r
  dueOn.value = r.dueOn
  dueOpen.value = true
}
async function run(action: () => Promise<unknown>) {
  saving.value = true
  try {
    await action()
    receiveOpen.value = false
    dueOpen.value = false
    await load()
  } finally {
    saving.value = false
  }
}
const saveAnswer = () =>
  run(async () => {
    const r = await api.post<ReferralView>(`/lab-referrals/${target.value!.id}/receive`, { ...answer, receivedAt: new Date(answer.receivedAt).toISOString() })
    toast.add({ title: t('labControl.saved'), description: r.tests.length ? t('referrals.enterResult') : undefined, color: 'success', icon: 'i-lucide-check' })
  })
const saveDue = () => run(() => api.patch(`/lab-referrals/${target.value!.id}/due`, { dueOn: dueOn.value }))
async function cancel(r: ReferralView) {
  const res = await confirm({ title: t('referrals.cancelTitle', { n: r.number }), description: t('referrals.cancelHint'), color: 'error', inputLabel: t('common.reason'), inputRequired: true, inputMinLength: 2, inputMaxLength: 500, confirmLabel: t('disposals.cancel') })
  if (res.confirmed) await run(() => api.post(`/lab-referrals/${r.id}/cancel`, { reason: res.value }))
}
</script>

<template>
  <div class="space-y-4">
    <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <button type="button" class="text-left" :aria-pressed="filter.state === 'SENT'" @click="toggle('SENT')"><StatCard :label="t('referrals.open')" :value="summary?.sent ?? '—'" icon="i-lucide-send" color="info" :loading="!summary" /></button>
      <button type="button" class="text-left" :aria-pressed="filter.state === 'OVERDUE'" @click="toggle('OVERDUE')"><StatCard :label="t('referrals.state.OVERDUE')" :value="summary?.overdue ?? '—'" icon="i-lucide-clock-alert" :color="summary?.overdue ? 'error' : 'neutral'" :loading="!summary" /></button>
    </div>
    <PageSection :title="t('laboratory.tabs.referrals')" :description="t('referrals.hint')" icon="i-lucide-send">
      <template #actions>
        <UInput v-model="filter.search" size="sm" icon="i-lucide-search" :placeholder="t('referrals.search')" />
        <UInput v-model="filter.dateFrom" type="date" size="sm" :aria-label="t('common.dateFrom')" />
        <UInput v-model="filter.dateTo" type="date" size="sm" :aria-label="t('common.dateTo')" />
        <USelect v-model="filter.state" size="sm" :items="stateItems" icon="i-lucide-filter" class="min-w-44" />
        <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-download" :loading="exporting" label="Excel" @click="exportXlsx" />
        <UButton v-if="canManage" size="sm" icon="i-lucide-plus" :label="t('referrals.send')" @click="sendOpen = true" />
      </template>
      <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-14" /></div>
      <EmptyState v-else-if="!items.length" icon="i-lucide-send" :title="t('disposals.empty')" compact />
      <ul v-else class="divide-y divide-default">
        <li v-for="r in items" :key="r.id" class="flex flex-wrap items-start gap-3 py-3 text-sm" :class="{ 'opacity-60': r.state === 'CANCELLED' }">
          <span class="w-32 shrink-0"><span class="block font-mono font-semibold">{{ r.sample.barcode }}</span><span class="text-xs text-muted">№ {{ r.number }}, {{ r.sample.sampleType }}</span></span>
          <div class="min-w-60 flex-1 space-y-0.5">
            <p class="font-medium">{{ r.destination }}</p>
            <p>{{ [r.tests.map((x) => x.name).join(', '), r.request].filter(Boolean).join('. ') }}</p>
            <p class="text-xs text-muted">{{ r.sample.source }}</p>
            <p class="text-xs text-muted">{{ t('referrals.sentLine', { at: formatDateTime(r.sentAt), name: who(r.sentBy) }) }}<template v-if="r.carriedBy">, {{ r.carriedBy }}</template><template v-if="r.doneHere">. {{ t('referrals.doneHere') }}</template></p>
            <p v-if="r.receivedAt" class="text-xs text-muted">{{ t('referrals.receivedLine', { at: formatDateTime(r.receivedAt), name: who(r.receivedBy) }) }}<template v-if="documentOf(r)">. {{ t('referrals.document') }}: {{ documentOf(r) }}</template><template v-if="r.sampleReturned">. {{ t('referrals.sampleReturned') }}</template><template v-if="r.note">. {{ r.note }}</template></p>
            <p v-if="r.cancelReason" class="text-xs text-error">{{ formatDateTime(r.cancelledAt) }}: {{ r.cancelReason }}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <span v-if="r.state === 'SENT'" class="text-xs" :class="r.overdueDays ? 'font-semibold text-error' : 'text-muted'">{{ r.overdueDays ? t('referrals.overdue', { n: r.overdueDays }) : t('referrals.dueLine', { date: formatDate(r.dueOn) }) }}</span>
            <UBadge :color="r.overdueDays ? 'error' : stateColor[r.state]" variant="subtle" :label="t(`referrals.state.${r.overdueDays ? 'OVERDUE' : r.state}`)" />
            <template v-if="canManage && r.state === 'SENT'">
              <UButton size="xs" icon="i-lucide-inbox" :label="t('referrals.receive')" @click="receive(r)" />
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-calendar-clock" :aria-label="t('referrals.changeDue')" @click="postpone(r)" />
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-undo-2" :aria-label="t('disposals.cancel')" @click="cancel(r)" />
            </template>
            <UButton v-else-if="canManage && r.state === 'RECEIVED'" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="t('common.edit')" @click="receive(r)" />
          </div>
        </li>
      </ul>
      <UPagination v-if="total > LIMIT" v-model:page="page" :total="total" :items-per-page="LIMIT" class="mt-3" />
    </PageSection>

    <ReferralSendModal v-model:open="sendOpen" @saved="load" />
    <UModal v-model:open="receiveOpen" :title="t('referrals.receive')" :description="target ? `${target.sample.barcode}, ${target.destination}` : ''">
      <template #body>
        <div class="space-y-3">
          <UFormField :label="t('referrals.receivedAt')" required><UInput v-model="answer.receivedAt" type="datetime-local" class="w-full" /></UFormField>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField :label="t('referrals.documentNumber')"><UInput v-model="answer.documentNumber" :maxlength="100" class="w-full" /></UFormField>
            <UFormField :label="t('referrals.documentDate')"><UInput v-model="answer.documentDate" type="date" class="w-full" /></UFormField>
          </div>
          <USwitch v-model="answer.sampleReturned" :label="t('referrals.sampleReturned')" />
          <UFormField :label="t('labControl.note')"><UInput v-model="answer.note" :maxlength="500" class="w-full" /></UFormField>
          <p class="text-xs text-muted">{{ t('referrals.receiveHint') }}</p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="receiveOpen = false" />
          <UButton icon="i-lucide-save" :loading="saving" :disabled="!answer.receivedAt" :label="t('common.save')" @click="saveAnswer" />
        </div>
      </template>
    </UModal>
    <UModal v-model:open="dueOpen" :title="t('referrals.changeDue')" :description="target ? `${target.sample.barcode}, ${target.destination}` : ''">
      <template #body><UFormField :label="t('referrals.dueOn')" required><UInput v-model="dueOn" type="date" class="w-full" /></UFormField></template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="dueOpen = false" />
          <UButton icon="i-lucide-save" :loading="saving" :disabled="!dueOn" :label="t('common.save')" @click="saveDue" />
        </div>
      </template>
    </UModal>
  </div>
</template>
