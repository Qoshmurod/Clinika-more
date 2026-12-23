<script setup lang="ts">
import type { Finding, FindingNotification, FindingState } from '~/types/registers'

/** Positive results and site samples that do not meet the requirement: who was told, and what is still open. */
const { t } = useI18n()
const branches = useBranchStore()
const api = useApi()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDate, formatDateTime } = useDate()

const LIMIT = 50
const STATES: FindingState[] = ['OPEN', 'NOTIFIED', 'NOT_REQUIRED', 'WITHDRAWN']
const stateColor = { OPEN: 'error', NOTIFIED: 'success', NOT_REQUIRED: 'neutral', WITHDRAWN: 'neutral' } as const
const filter = reactive({ state: 'OPEN', search: '', dateFrom: '', dateTo: '' })
const stateItems = computed(() => [{ value: 'ALL', label: t('common.all') }, ...STATES.map((value) => ({ value, label: t(`registers.findings.state.${value}`) }))])
const query = () => ({ state: filter.state === 'ALL' ? undefined : filter.state, search: filter.search || undefined, dateFrom: filter.dateFrom || undefined, dateTo: filter.dateTo || undefined })
const page = ref(1)
const total = ref(0)
const items = ref<Finding[]>([])
const loading = ref(false)

let request = 0
async function load() {
  const current = ++request
  loading.value = true
  try {
    const res = await api.list<Finding>('/lab-findings', { ...query(), page: page.value, limit: LIMIT })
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
    await api.download('/lab-findings/export', query(), 'topilmalar.xlsx')
  } finally {
    exporting.value = false
  }
}

const subject = (f: Finding) => (f.patient ? [f.patient.lastName, f.patient.firstName, f.patient.middleName].filter(Boolean).join(' ') : (f.site?.organization ?? ''))
const details = (f: Finding) =>
  (f.patient ? [f.patient.patientCode, f.patient.birthDate && formatDate(f.patient.birthDate), f.patient.phone, f.patient.address] : [f.site?.objectName, f.site?.name, f.site?.barcode, f.site?.address]).filter(Boolean).join(' · ')
const notice = (n: FindingNotification) => [n.recipient, formatDateTime(n.notifiedAt), n.channel, n.reference && `№ ${n.reference}`, n.note, n.createdBy && `${n.createdBy.lastName} ${n.createdBy.firstName}`].filter(Boolean).join(' · ')

const target = ref<Finding | null>(null)
const open = ref(false)
const saving = ref(false)
const form = reactive({ recipient: '', channel: '', reference: '', note: '', notifiedAt: '' })
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
function notify(f: Finding) {
  target.value = f
  Object.assign(form, { recipient: '', channel: '', reference: '', note: '', notifiedAt: local(new Date()) })
  open.value = true
}
async function save() {
  if (!target.value || form.recipient.trim().length < 2 || !form.notifiedAt) return
  saving.value = true
  try {
    await api.post(`/lab-findings/${target.value.id}/notifications`, { ...form, notifiedAt: new Date(form.notifiedAt).toISOString() })
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    await load()
  } finally {
    saving.value = false
  }
}
async function removeNotice(f: Finding, n: FindingNotification) {
  const r = await confirm({ title: t('registers.findings.removeTitle'), description: notice(n), color: 'error', confirmLabel: t('common.remove') })
  if (!r.confirmed) return
  await api.del(`/lab-findings/${f.id}/notifications/${n.id}`)
  await load()
}
async function notRequired(f: Finding) {
  const r = await confirm({ title: t('registers.findings.notRequired'), description: `${subject(f)}: ${f.items.map((i) => i.name).join(', ')}`, inputLabel: t('common.reason'), inputRequired: true, inputMinLength: 2, inputMaxLength: 500 })
  if (!r.confirmed) return
  await api.put(`/lab-findings/${f.id}/not-required`, { reason: r.value })
  await load()
}
async function reopen(f: Finding) {
  await api.del(`/lab-findings/${f.id}/not-required`)
  await load()
}
</script>

<template>
  <PageSection :title="t('registers.tabs.findings')" :description="t('registers.findings.hint')" icon="i-lucide-siren">
    <template #actions>
      <UInput v-model="filter.search" size="sm" icon="i-lucide-search" :placeholder="t('registers.findings.search')" />
      <UInput v-model="filter.dateFrom" type="date" size="sm" :aria-label="t('common.dateFrom')" />
      <UInput v-model="filter.dateTo" type="date" size="sm" :aria-label="t('common.dateTo')" />
      <USelect v-model="filter.state" size="sm" :items="stateItems" icon="i-lucide-filter" class="min-w-44" />
      <UButton size="sm" icon="i-lucide-download" :loading="exporting" label="Excel" @click="exportXlsx" />
    </template>
    <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-14" /></div>
    <EmptyState v-else-if="!items.length" icon="i-lucide-siren" :title="t('registers.findings.empty')" :description="t('registers.findings.emptyHint')" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="f in items" :key="f.id" class="flex flex-wrap items-start gap-3 py-3" :class="{ 'opacity-60': f.state === 'WITHDRAWN' }">
        <span class="w-32 shrink-0 text-xs text-muted">{{ formatDateTime(f.foundAt) }}</span>
        <div class="min-w-60 flex-1">
          <p class="text-sm font-medium">{{ subject(f) }}</p>
          <p class="text-xs text-muted">{{ details(f) }}</p>
          <p v-if="branches.isAll" class="text-xs text-dimmed">{{ branches.nameOf(f.branchId) }}</p>
          <p class="mt-1 flex flex-wrap gap-1">
            <UBadge v-for="(i, index) in f.items" :key="index" color="error" variant="subtle" :label="i.value ? `${i.name}: ${i.value}` : i.name" class="whitespace-normal" />
            <UBadge v-if="f.isPreliminary" color="warning" variant="subtle" :label="t('laboratory.microbiology.preliminary')" />
          </p>
          <ul v-if="f.notifications.length" class="mt-1 space-y-0.5">
            <li v-for="n in f.notifications" :key="n.id" class="flex items-center gap-1 text-xs">
              <UIcon name="i-lucide-send" class="size-3.5 shrink-0 text-muted" />
              <span>{{ notice(n) }}</span>
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('common.remove')" @click="removeNotice(f, n)" />
            </li>
          </ul>
          <p v-if="f.state === 'OPEN' && f.notifications.length" class="text-xs text-warning">{{ t('registers.findings.changed') }}</p>
          <p v-if="f.withdrawReason" class="text-xs text-muted">{{ formatDateTime(f.withdrawnAt) }} · {{ f.withdrawReason }}</p>
          <p v-else-if="f.notRequiredReason" class="text-xs text-muted">{{ f.notRequiredReason }}<template v-if="f.notRequiredBy"> · {{ f.notRequiredBy.lastName }} {{ f.notRequiredBy.firstName }}</template></p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <UBadge :color="stateColor[f.state]" variant="subtle" :label="t(`registers.findings.state.${f.state}`)" />
          <UButton v-if="f.state !== 'NOT_REQUIRED'" size="xs" icon="i-lucide-send" :variant="f.state === 'OPEN' ? 'solid' : 'soft'" :label="t('registers.findings.notify')" @click="notify(f)" />
          <UButton v-if="f.state === 'OPEN'" size="xs" color="neutral" variant="ghost" :label="t('registers.findings.notRequired')" @click="notRequired(f)" />
          <UButton v-if="f.state === 'NOT_REQUIRED'" size="xs" color="neutral" variant="ghost" :label="t('registers.findings.reopen')" @click="reopen(f)" />
        </div>
      </li>
    </ul>
    <UPagination v-if="total > LIMIT" v-model:page="page" :total="total" :items-per-page="LIMIT" class="mt-3" />

    <UModal v-model:open="open" :title="t('registers.findings.notify')" :description="target ? subject(target) : ''">
      <template #body>
        <div class="space-y-3">
          <UFormField :label="t('registers.findings.recipient')" required><UInput v-model="form.recipient" :maxlength="200" class="w-full" /></UFormField>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField :label="t('registers.findings.notifiedAt')" required><UInput v-model="form.notifiedAt" type="datetime-local" class="w-full" /></UFormField>
            <UFormField :label="t('registers.findings.channel')"><UInput v-model="form.channel" :maxlength="100" class="w-full" /></UFormField>
            <UFormField :label="t('registers.findings.reference')"><UInput v-model="form.reference" :maxlength="100" class="w-full" /></UFormField>
            <UFormField :label="t('labControl.note')"><UInput v-model="form.note" :maxlength="500" class="w-full" /></UFormField>
          </div>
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
