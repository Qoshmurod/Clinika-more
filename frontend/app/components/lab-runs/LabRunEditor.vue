<script setup lang="ts">
import type { Assay, RunOptions, RunSample, RunView, RunWell, WellOutcome } from '~/types/runs'

/**
 * One plate or amplification run: controls and samples by well, readings typed or pasted from the device. The server
 * reads the plate on every save; a completed run hands its answers over to the patients' draft results.
 */
const props = defineProps<{ runId: string | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDate, formatDateTime, isoDate } = useDate()

interface Row { key: number; position: string; controlCode: string | null; sample: RunSample | null; value: string; internal: string; read: RunWell | null }
let nextKey = 0
const run = ref<RunView | null>(null)
const assays = ref<Assay[]>([])
const options = ref<RunOptions>({ tests: [], reagents: [], equipment: [] })
const loading = ref(false)
const busy = ref(false)
const form = reactive({ assayId: undefined as string | undefined, day: '', kitLot: '', kitExpiresOn: '', equipmentId: undefined as string | undefined, note: '' })
const rows = ref<Row[]>([])
const waiting = ref<RunSample[]>([])
/** Edited since the last reading: the outcomes shown would be old. */
const dirty = ref(false)

const assay = computed(() => assays.value.find((a) => a.id === (run.value?.assayId ?? form.assayId)))
const rules = computed(() => (run.value && run.value.status !== 'DRAFT' ? run.value.rules : (assay.value?.rules ?? run.value?.rules)))
const pcr = computed(() => rules.value?.method === 'PCR')
const editable = computed(() => auth.can('LAB_REPORTS_ENTER') && (!run.value || run.value.status === 'DRAFT'))

function show(r: RunView) {
  run.value = r
  Object.assign(form, { assayId: r.assayId, day: r.day, kitLot: r.kitLot ?? '', kitExpiresOn: r.kitExpiresOn ?? '', equipmentId: r.equipmentId ?? undefined, note: r.note ?? '' })
  rows.value = r.wells.map((w) => ({
    key: nextKey++,
    position: w.position,
    controlCode: w.controlCode,
    sample: w.sample,
    value: w.noSignal ? '-' : String(w.value ?? ''),
    internal: String(w.internalControl ?? ''),
    read: w,
  }))
  void nextTick(() => (dirty.value = false))
}
async function loadWaiting() {
  waiting.value = form.assayId && editable.value ? await api.get<RunSample[]>('/lab-runs/samples', { assayId: form.assayId }) : []
}
watch(open, async (o) => {
  if (!o) return
  run.value = null
  rows.value = []
  waiting.value = []
  scan.value = ''
  pasted.value = ''
  Object.assign(form, { assayId: undefined, day: isoDate(), kitLot: '', kitExpiresOn: '', equipmentId: undefined, note: '' })
  loading.value = true
  try {
    const [a, op, r] = await Promise.all([
      api.get<Assay[]>('/lab-runs/assays'),
      api.get<RunOptions>('/lab-runs/options'),
      props.runId ? api.get<RunView>(`/lab-runs/${props.runId}`) : null,
    ])
    assays.value = a
    options.value = op
    if (r) show(r)
    if (r) await loadWaiting()
  } finally {
    loading.value = false
  }
})
watch([rows, form], () => (dirty.value = true), { deep: true })

const assayItems = computed(() => assays.value.filter((a) => a.isActive).map((a) => ({ value: a.id, label: `${a.name} (${t(`runs.method.${a.rules.method}`)})` })))
const equipmentItems = computed(() => {
  const items = options.value.equipment.map((e) => ({ value: e.id, label: e.name }))
  const old = run.value?.equipmentId
  return old && !items.some((i) => i.value === old) ? [...items, { value: old, label: run.value!.equipmentName ?? '' }] : items
})
const lotItems = computed(() => (assay.value?.lots ?? []).map((l, i) => ({ value: i, label: `${l.lotNumber ?? '—'} (${formatDate(l.expiresOn)})` })))
const pickedLot = ref<number | undefined>()
watch(pickedLot, (i) => {
  const lot = i === undefined ? undefined : assay.value?.lots[i]
  if (!lot) return
  form.kitLot = lot.lotNumber ?? ''
  form.kitExpiresOn = lot.expiresOn
  void nextTick(() => (pickedLot.value = undefined))
})
const kitExpired = computed(() => !!form.kitExpiresOn && !!form.day && form.kitExpiresOn < form.day)

// ---- wells ----
const order = (position: string) => PLATE_POSITIONS.indexOf(position)
const sortRows = () => rows.value.sort((a, b) => order(a.position) - order(b.position))
const free = () => PLATE_POSITIONS.find((p) => !rows.value.some((r) => r.position === p))
function addWell(controlCode: string | null, sample: RunSample | null): boolean {
  const position = free()
  if (!position) {
    toast.add({ title: t('runs.full'), color: 'warning' })
    return false
  }
  rows.value.push({ key: nextKey++, position, controlCode, sample, value: '', internal: '', read: null })
  sortRows()
  return true
}
const positionItems = (r: Row) => PLATE_POSITIONS.filter((p) => p === r.position || !rows.value.some((x) => x.position === p))
function pickAssay(id: string) {
  form.assayId = id
  rows.value = []
  for (const c of assay.value?.rules.controls ?? []) for (let i = 0; i < c.wells; i++) addWell(c.code, null)
  void loadWaiting()
}
const controlItems = computed(() => (rules.value?.controls ?? []).map((c) => ({ label: `${c.code}: ${c.name}`, onSelect: () => void addWell(c.code, null) })))
const notAdded = computed(() => waiting.value.filter((s) => !rows.value.some((r) => r.sample?.id === s.id)))
function addAll() {
  for (const s of notAdded.value) if (!addWell(null, s)) break
}
const scan = ref('')
async function addScanned() {
  const barcode = scan.value.trim()
  if (!barcode || !form.assayId) return
  scan.value = ''
  const [sample] = await api.get<RunSample[]>('/lab-runs/samples', { assayId: form.assayId, barcode })
  if (!sample) toast.add({ title: t('runs.sampleNotFound', { code: barcode }), color: 'error' })
  else if (rows.value.some((r) => r.sample?.id === sample.id)) toast.add({ title: t('runs.sampleAdded', { code: barcode }), color: 'warning' })
  else addWell(null, sample)
}
const sampleTitle = (s: RunSample) => (s.patient ? `${personName(s.patient, true)} · ${s.patient.patientCode}` : `${s.site?.organization ?? ''}: ${s.site?.name ?? ''}`)

const pasted = ref('')
function applyPasted() {
  const parsed = parsePlateText(pasted.value)
  let filled = 0
  rows.value.forEach((r, i) => {
    const value = 'inOrder' in parsed ? parsed.inOrder[i] : parsed.byPosition[r.position]
    if (value === undefined || parseReading(value).wrong) return
    r.value = value
    filled++
  })
  toast.add({ title: t('runs.pastedCount', { n: filled, total: rows.value.length }), color: filled ? 'success' : 'warning' })
  if (filled) pasted.value = ''
}

const wrong = computed(() => rows.value.some((r) => {
  const v = parseReading(r.value)
  return v.wrong || (v.noSignal && !pcr.value) || parseReading(r.internal).wrong
}))

// ---- plate map ----
const rowAt = computed(() => new Map(rows.value.map((r) => [r.position, r])))
const failed = computed(() => new Set(dirty.value ? [] : (run.value?.problems ?? []).map((p) => p.position)))
const outcome = (r: Row): WellOutcome | null => (dirty.value ? null : (r.read?.outcome ?? null))
const CELL: Record<WellOutcome, string> = { POSITIVE: 'bg-error/20 text-error', NEGATIVE: 'bg-success/20 text-success', GREY: 'bg-warning/25 text-warning', INVALID: 'bg-elevated text-muted line-through' }
function cellClass(position: string): string {
  const r = rowAt.value.get(position)
  if (!r) return 'border-dashed text-dimmed'
  if (failed.value.has(position)) return 'bg-error text-inverted'
  const o = outcome(r)
  return o ? CELL[o] : r.controlCode ? 'bg-info/15 text-info' : 'bg-elevated'
}
const cellText = (position: string) => {
  const r = rowAt.value.get(position)
  return r ? (r.controlCode ?? r.sample?.barcode.slice(-4) ?? '') : ''
}
const problemText = (p: RunView['problems'][number]) => t(`runs.problem.${p.code}`, { control: p.control ?? '', position: p.position ?? '' })

// ---- actions ----
async function act(action: () => Promise<RunView>, message?: string): Promise<boolean> {
  busy.value = true
  try {
    show(await action())
    if (message) toast.add({ title: message, color: 'success', icon: 'i-lucide-check' })
    emit('changed')
    return true
  } finally {
    busy.value = false
  }
}
function put(): Promise<RunView> {
  const body = {
    day: form.day,
    kitLot: form.kitLot.trim() || null,
    kitExpiresOn: form.kitExpiresOn || null,
    equipmentId: form.equipmentId ?? null,
    note: form.note.trim() || null,
    wells: rows.value.map((r) => {
      const { value, noSignal } = parseReading(r.value)
      return { position: r.position, controlCode: r.controlCode, sampleId: r.sample?.id ?? null, value, noSignal, internalControl: pcr.value ? parseReading(r.internal).value : null }
    }),
  }
  return run.value ? api.put<RunView>(`/lab-runs/${run.value.id}`, body) : api.post<RunView>('/lab-runs', { ...body, assayId: form.assayId })
}
const ready = computed(() => !!form.assayId && !!form.day && !wrong.value)
const save = () => act(put, t('labControl.saved'))
async function complete() {
  await act(put)
  if (!run.value) return
  const wells = run.value.wells.filter((w) => w.sample)
  const n = (o: WellOutcome) => wells.filter((w) => w.outcome === o).length
  const failedRun = run.value.problems.length > 0
  const r = await confirm({
    title: t(failedRun ? 'runs.completeFailedTitle' : 'runs.completeTitle'),
    description: failedRun ? run.value.problems.map(problemText).join('; ') : t('runs.completeHint', { positive: n('POSITIVE'), negative: n('NEGATIVE'), repeat: n('GREY') + n('INVALID') }),
    color: failedRun ? 'error' : 'primary',
    confirmLabel: t('runs.complete'),
  })
  if (r.confirmed) await act(() => api.post<RunView>(`/lab-runs/${run.value!.id}/complete`), t('runs.completed'))
}
async function cancelRun() {
  const r = await confirm({ title: t('runs.cancelTitle'), description: t('runs.cancelHint'), color: 'error', inputLabel: t('laboratory.reports.reason'), inputRequired: true, inputMinLength: 2, inputMaxLength: 500, confirmLabel: t('runs.cancel') })
  if (r.confirmed) await act(() => api.post<RunView>(`/lab-runs/${run.value!.id}/cancel`, { reason: r.value }))
}
async function remove() {
  const r = await confirm({ title: t('runs.removeTitle'), color: 'error', confirmLabel: t('common.remove') })
  if (!r.confirmed) return
  await api.del(`/lab-runs/${run.value!.id}`)
  open.value = false
  emit('changed')
}
const exportXlsx = () => api.download(`/lab-runs/${run.value!.id}/export`, {}, 'seriya.xlsx')
const userName = (u: { firstName: string; lastName: string } | null) => (u ? `${u.lastName} ${u.firstName}` : '—')
</script>

<template>
  <UModal
    v-model:open="open"
    :title="run ? t('runs.number', { number: run.runNumber }) : t('runs.add')"
    :description="run ? `${run.assayName} · ${run.testName}` : t('runs.addHint')"
    :ui="{ content: 'sm:max-w-5xl' }"
  >
    <template #body>
      <div v-if="loading" class="space-y-2"><USkeleton v-for="i in 6" :key="i" class="h-9" /></div>
      <EmptyState v-else-if="!run && !assayItems.length" icon="i-lucide-sliders-horizontal" :title="t('runs.assays.empty')" :description="t('runs.assays.emptyHint')" compact />
      <div v-else class="space-y-4">
        <div v-if="run" class="flex flex-wrap items-center gap-2 text-sm">
          <UBadge :color="RUN_STATUS_COLOR[run.status]" variant="subtle" :label="t(`runs.status.${run.status}`)" />
          <UBadge v-if="run.isValid === false" color="error" :label="t('runs.controlsFailed')" />
          <span v-if="run.completedAt" class="text-muted">{{ userName(run.completedBy) }}, {{ formatDateTime(run.completedAt) }}</span>
          <span v-else class="text-muted">{{ userName(run.createdBy) }}</span>
        </div>
        <UAlert v-if="run?.cancelReason" color="error" variant="subtle" icon="i-lucide-ban" :title="`${userName(run.cancelledBy)}: ${run.cancelReason}`" />
        <UAlert v-if="run?.problems.length && !dirty" color="error" variant="subtle" icon="i-lucide-triangle-alert" :title="t('runs.controlsFailed')" :description="run.problems.map(problemText).join('; ')" />
        <UAlert v-if="kitExpired" color="warning" variant="subtle" icon="i-lucide-calendar-x" :title="t('runs.kitExpired')" />

        <div class="grid gap-3 sm:grid-cols-3">
          <UFormField v-if="!run" :label="t('runs.assays.one')" required><USelect :model-value="form.assayId" :items="assayItems" class="w-full" @update:model-value="(v) => pickAssay(String(v))" /></UFormField>
          <UFormField :label="t('runs.day')" required><UInput v-model="form.day" type="date" :max="isoDate()" :disabled="!editable" class="w-full" /></UFormField>
          <UFormField :label="t('runs.equipment')"><USelectMenu v-model="form.equipmentId" :items="equipmentItems" value-key="value" clear :disabled="!editable" class="w-full" /></UFormField>
          <UFormField :label="t('runs.kitLot')">
            <div class="flex gap-1.5">
              <UInput v-model="form.kitLot" :maxlength="60" :disabled="!editable" class="w-full" />
              <USelect v-if="editable && lotItems.length" v-model="pickedLot" :items="lotItems" :placeholder="t('runs.fromStock')" class="w-36 shrink-0" />
            </div>
          </UFormField>
          <UFormField :label="t('runs.kitExpiresOn')"><UInput v-model="form.kitExpiresOn" type="date" :disabled="!editable" class="w-full" /></UFormField>
          <UFormField :label="t('labControl.note')"><UInput v-model="form.note" :maxlength="500" :disabled="!editable" class="w-full" /></UFormField>
        </div>

        <template v-if="rules">
          <div class="overflow-x-auto">
            <table class="text-center text-[11px]" :aria-label="t('runs.plate')">
              <thead class="text-muted"><tr><th /><th v-for="c in PLATE_COLUMNS" :key="c" class="w-14 font-normal">{{ c }}</th></tr></thead>
              <tbody>
                <tr v-for="r in PLATE_ROWS" :key="r">
                  <th class="pr-1 font-normal text-muted">{{ r }}</th>
                  <td v-for="c in PLATE_COLUMNS" :key="c" class="p-0.5"><div class="h-6 w-12 truncate rounded border border-default px-1 leading-6" :class="cellClass(`${r}${c}`)">{{ cellText(`${r}${c}`) }}</div></td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-if="editable" class="flex flex-wrap items-center gap-2">
            <form class="flex gap-1.5" @submit.prevent="addScanned">
              <UInput v-model="scan" size="sm" icon="i-lucide-scan-barcode" :placeholder="t('laboratory.samples.scanPlaceholder')" class="w-56" />
              <UButton type="submit" size="sm" variant="soft" icon="i-lucide-plus" :aria-label="t('runs.addSample')" />
            </form>
            <UButton v-if="notAdded.length" size="sm" variant="soft" icon="i-lucide-list-plus" :label="t('runs.addWaiting', { n: notAdded.length })" @click="addAll" />
            <UDropdownMenu :items="controlItems"><UButton size="sm" color="neutral" variant="soft" icon="i-lucide-flask-conical" :label="t('runs.assays.addControl')" /></UDropdownMenu>
          </div>

          <div v-if="rows.length" class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="text-left text-xs text-muted">
                <tr>
                  <th class="py-1 pr-2">{{ t('runs.well') }}</th>
                  <th class="py-1 pr-2">{{ t('runs.sample') }}</th>
                  <th class="py-1 pr-2">{{ t(pcr ? 'runs.ct' : 'runs.density') }}</th>
                  <th class="py-1 pr-2">{{ t(pcr ? 'runs.internalControl' : 'runs.ratio') }}</th>
                  <th class="py-1 pr-2">{{ t('runs.result') }}</th>
                  <th />
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="r in rows" :key="r.key">
                  <td class="py-1 pr-2">
                    <USelect v-if="editable" v-model="r.position" :items="positionItems(r)" size="xs" :aria-label="t('runs.well')" class="w-18" @update:model-value="sortRows" />
                    <span v-else class="font-mono">{{ r.position }}</span>
                  </td>
                  <td class="py-1 pr-2">
                    <template v-if="r.sample"><span class="font-mono font-medium">{{ r.sample.barcode }}</span> <span class="text-xs text-muted">{{ sampleTitle(r.sample) }}</span></template>
                    <span v-else class="text-info">{{ r.controlCode }} <span class="text-xs">{{ rules.controls.find((c) => c.code === r.controlCode)?.name }}</span></span>
                  </td>
                  <td class="py-1 pr-2">
                    <UInput v-if="editable" v-model="r.value" size="xs" inputmode="text" :color="parseReading(r.value).wrong ? 'error' : undefined" :highlight="parseReading(r.value).wrong" :aria-label="`${r.position}: ${t(pcr ? 'runs.ct' : 'runs.density')}`" class="w-20" />
                    <span v-else class="tabular">{{ r.value || '—' }}</span>
                  </td>
                  <td class="py-1 pr-2">
                    <template v-if="pcr">
                      <UInput v-if="editable && r.sample" v-model="r.internal" size="xs" inputmode="decimal" :aria-label="`${r.position}: ${t('runs.internalControl')}`" class="w-20" />
                      <span v-else class="tabular">{{ r.internal }}</span>
                    </template>
                    <span v-else class="tabular text-muted">{{ dirty ? '' : (r.read?.ratio ?? '') }}</span>
                  </td>
                  <td class="py-1 pr-2">
                    <UBadge v-if="failed.has(r.position)" color="error" variant="subtle" :label="t('runs.outOfLimits')" />
                    <UBadge v-else-if="outcome(r)" :color="OUTCOME_COLOR[outcome(r)!]" variant="subtle" :label="r.read?.answer ?? t(`runs.outcome.${outcome(r)}`)" />
                    <span v-if="run?.status === 'COMPLETED' && r.read?.transferSkip" class="ml-1 text-xs text-muted">{{ t(`runs.skip.${r.read.transferSkip}`) }}</span>
                  </td>
                  <td class="py-1 text-right"><UButton v-if="editable" size="xs" color="error" variant="ghost" icon="i-lucide-x" :aria-label="`${r.position}: ${t('common.remove')}`" @click="rows = rows.filter((x) => x.key !== r.key)" /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="!pcr && run?.cutoff != null && !dirty" class="text-sm">{{ t('runs.cutoffValue', { value: run.cutoff }) }}</p>
          <p v-if="editable && dirty && rows.length" class="text-xs text-muted">{{ t('runs.readOnSave') }}<template v-if="pcr"> {{ t('runs.noSignalHint') }}</template></p>
          <UFormField v-if="editable && rows.length" :label="t('runs.paste')" :help="t('runs.pasteHint')">
            <div class="flex items-start gap-2">
              <UTextarea v-model="pasted" :rows="3" class="w-full font-mono" />
              <UButton size="sm" variant="soft" icon="i-lucide-clipboard-paste" :disabled="!pasted.trim()" :label="t('runs.pasteApply')" @click="applyPasted" />
            </div>
          </UFormField>
        </template>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap justify-between gap-2">
        <div class="flex gap-2">
          <UButton v-if="run" color="neutral" variant="outline" icon="i-lucide-download" label="Excel" @click="exportXlsx" />
          <UButton v-if="run?.status === 'DRAFT' && editable" color="error" variant="ghost" icon="i-lucide-trash-2" :label="t('common.remove')" @click="remove" />
        </div>
        <div class="flex gap-2">
          <UButton v-if="editable" color="neutral" variant="soft" icon="i-lucide-save" :loading="busy" :disabled="!ready" :label="t('common.save')" @click="save" />
          <UButton v-if="editable" icon="i-lucide-check-check" :loading="busy" :disabled="!ready || !rows.length" :label="t('runs.complete')" @click="complete" />
          <UButton v-if="run?.status === 'COMPLETED' && auth.can('LAB_REPORTS_APPROVE')" color="error" variant="outline" icon="i-lucide-ban" :label="t('runs.cancel')" @click="cancelRun" />
        </div>
      </div>
    </template>
  </UModal>
</template>
