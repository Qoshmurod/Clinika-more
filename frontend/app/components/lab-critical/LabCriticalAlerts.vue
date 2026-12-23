<script setup lang="ts">
import type { CriticalAlert, CriticalState } from '~/types/critical'

/** Critical results: open ones wait for a responsible person; the list keeps who was told and who acknowledged. */
const { t } = useI18n()
const branches = useBranchStore()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDate, formatDateTime } = useDate()
const { on, onReconnect } = useRealtime()

const LIMIT = 50
const STATES: CriticalState[] = ['OPEN', 'ACKNOWLEDGED', 'WITHDRAWN']
const stateColor = { OPEN: 'error', ACKNOWLEDGED: 'success', WITHDRAWN: 'neutral' } as const
const filter = reactive({ state: 'OPEN', search: '', dateFrom: '', dateTo: '' })
const stateItems = computed(() => [{ value: 'ALL', label: t('common.all') }, ...STATES.map((value) => ({ value, label: t(`critical.state.${value}`) }))])
const query = () => ({ state: filter.state === 'ALL' ? undefined : filter.state, search: filter.search || undefined, dateFrom: filter.dateFrom || undefined, dateTo: filter.dateTo || undefined })
const page = ref(1)
const total = ref(0)
const items = ref<CriticalAlert[]>([])
const loading = ref(false)

let request = 0
async function load() {
  const current = ++request
  loading.value = true
  try {
    const res = await api.list<CriticalAlert>('/lab-critical-alerts', { ...query(), page: page.value, limit: LIMIT })
    if (current !== request) return
    items.value = res.data
    total.value = res.meta?.total ?? res.data.length
  } finally {
    if (current === request) loading.value = false
  }
}
onMounted(load)
on('lab:critical', () => void load())
onReconnect(() => void load())
watch(page, load)
watchDebounced(filter, () => {
  if (page.value === 1) void load()
  else page.value = 1
}, { debounce: 300 })

const exporting = ref(false)
async function exportXlsx() {
  exporting.value = true
  try {
    await api.download('/lab-critical-alerts/export', query(), 'kritik-natijalar.xlsx')
  } finally {
    exporting.value = false
  }
}

const canAcknowledge = computed(() => auth.can('LAB_CRITICAL_ACKNOWLEDGE') || auth.hasRole('DOCTOR'))
const isOwn = (a: CriticalAlert) => !auth.isSuperAdmin && a.enteredBy?.id === auth.user?.id
const details = (a: CriticalAlert) => [a.patient.patientCode, a.patient.birthDate && formatDate(a.patient.birthDate), a.patient.phone, a.title].filter(Boolean).join(' · ')
const values = (a: CriticalAlert) => a.items.map((i) => `${i.name}: ${i.value}${i.unit ? ` ${i.unit}` : ''}`).join(', ')

async function acknowledge(a: CriticalAlert) {
  const r = await confirm({
    title: `${personName(a.patient, true)}: ${values(a)}`,
    description: t('critical.acknowledgeHint'),
    inputLabel: t('critical.done'),
    inputMaxLength: 500,
    confirmLabel: t('critical.acknowledge'),
  })
  if (!r.confirmed) return
  await api.post(`/lab-critical-alerts/${a.id}/acknowledge`, { note: r.value || null })
  await load()
}

const target = ref<CriticalAlert | null>(null)
const open = ref(false)
const saving = ref(false)
const form = reactive({ recipient: '', channel: '', note: '', notifiedAt: '' })
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
function inform(a: CriticalAlert) {
  target.value = a
  Object.assign(form, { recipient: '', channel: '', note: '', notifiedAt: local(new Date()) })
  open.value = true
}
async function save() {
  if (!target.value || form.recipient.trim().length < 2 || !form.notifiedAt) return
  saving.value = true
  try {
    await api.post(`/lab-critical-alerts/${target.value.id}/informed`, { ...form, notifiedAt: new Date(form.notifiedAt).toISOString() })
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    await load()
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PageSection :title="t('laboratory.tabs.critical')" :description="t('critical.hint')" icon="i-lucide-siren">
    <template #actions>
      <UInput v-model="filter.search" size="sm" icon="i-lucide-search" :placeholder="t('critical.search')" />
      <UInput v-model="filter.dateFrom" type="date" size="sm" :aria-label="t('common.dateFrom')" />
      <UInput v-model="filter.dateTo" type="date" size="sm" :aria-label="t('common.dateTo')" />
      <USelect v-model="filter.state" size="sm" :items="stateItems" icon="i-lucide-filter" class="min-w-44" />
      <UButton size="sm" icon="i-lucide-download" :loading="exporting" label="Excel" @click="exportXlsx" />
    </template>
    <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-14" /></div>
    <EmptyState v-else-if="!items.length" icon="i-lucide-siren" :title="t('critical.empty')" :description="t('critical.emptyHint')" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="a in items" :key="a.id" class="flex flex-wrap items-start gap-3 py-3" :class="{ 'opacity-60': a.state === 'WITHDRAWN' }">
        <span class="w-32 shrink-0 text-xs text-muted">{{ formatDateTime(a.changedAt) }}</span>
        <div class="min-w-60 flex-1">
          <p class="text-sm font-medium">{{ personName(a.patient, true) }}</p>
          <p class="text-xs text-muted">{{ details(a) }}</p>
          <p v-if="branches.isAll" class="text-xs text-dimmed">{{ branches.nameOf(a.branchId) }}</p>
          <p class="my-1 flex flex-wrap gap-1">
            <UBadge v-for="i in a.items" :key="i.testId" color="error" variant="subtle" class="whitespace-normal tabular" :label="`${i.name}: ${i.value}${i.unit ? ` ${i.unit}` : ''} (${i.flag === 'LL' ? '<' : '>'} ${i.limit})`" />
          </p>
          <p v-if="a.enteredBy" class="text-xs text-muted">{{ t('critical.enteredBy', { name: `${a.enteredBy.lastName} ${a.enteredBy.firstName}` }) }}</p>
          <CriticalEvents :events="a.events" />
          <p v-if="a.state === 'OPEN' && a.events.some((e) => e.kind === 'ACKNOWLEDGED')" class="text-xs text-warning">{{ t('critical.changed') }}</p>
          <p v-if="a.withdrawReason" class="text-xs text-muted">{{ formatDateTime(a.withdrawnAt) }} · {{ a.withdrawReason }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <UBadge :color="stateColor[a.state]" variant="subtle" :label="t(`critical.state.${a.state}`)" />
          <template v-if="a.state !== 'WITHDRAWN'">
            <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-phone" :label="t('critical.inform')" @click="inform(a)" />
            <UTooltip v-if="a.state === 'OPEN' && canAcknowledge" :text="isOwn(a) ? t('critical.notYourself') : ''">
              <UButton size="xs" icon="i-lucide-check-check" :disabled="isOwn(a)" :label="t('critical.acknowledge')" @click="acknowledge(a)" />
            </UTooltip>
          </template>
        </div>
      </li>
    </ul>
    <UPagination v-if="total > LIMIT" v-model:page="page" :total="total" :items-per-page="LIMIT" class="mt-3" />

    <UModal v-model:open="open" :title="t('critical.inform')" :description="target ? `${personName(target.patient, true)}: ${values(target)}` : ''">
      <template #body>
        <div class="space-y-3">
          <UFormField :label="t('registers.findings.recipient')" required><UInput v-model="form.recipient" :maxlength="200" class="w-full" /></UFormField>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField :label="t('registers.findings.notifiedAt')" required><UInput v-model="form.notifiedAt" type="datetime-local" class="w-full" /></UFormField>
            <UFormField :label="t('registers.findings.channel')"><UInput v-model="form.channel" :maxlength="100" class="w-full" /></UFormField>
          </div>
          <UFormField :label="t('labControl.note')"><UInput v-model="form.note" :maxlength="500" class="w-full" /></UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-save" :loading="saving" :disabled="form.recipient.trim().length < 2 || !form.notifiedAt" :label="t('common.save')" @click="save" />
        </div>
      </template>
    </UModal>
  </PageSection>
</template>
