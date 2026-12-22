<script setup lang="ts">
import type { Reagent } from '~/types/api'
import type { ReagentNormView, ReagentUsageRow } from '~/types/lab'
import { formatQty } from '~/utils/quantity'

/** Usage report (received, used by norm / by hand, written off, count differences) and the norms per test. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { isoDate, startOfMonth, formatDateTime } = useDate()
const { store, serviceOptions } = useLookupOptions()

const range = reactive({ dateFrom: startOfMonth(), dateTo: isoDate() })
const rows = ref<ReagentUsageRow[]>([])
const norms = ref<ReagentNormView[]>([])
const loading = ref(false)
const canNorms = computed(() => auth.can('REAGENT_NORMS_MANAGE'))
const canReport = computed(() => auth.can('CONTROL_REPORTS_VIEW'))

async function load() {
  loading.value = true
  try {
    const [usage, list] = await Promise.all([
      canReport.value ? api.get<{ rows: ReagentUsageRow[] }>('/lab-control/reagents/usage', { ...range }) : Promise.resolve({ rows: [] }),
      api.get<ReagentNormView[]>('/lab-control/norms'),
    ])
    rows.value = usage.rows.filter((r) => r.reagent.isActive || r.received || r.normUsed || r.manualUsed)
    norms.value = list
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(range, load)

/** Unexplained loss: shortages found by counts, plus norm needs not covered by stock. */
const loss = (r: ReagentUsageRow) => Math.max(0, -r.inventoryDiff) + r.shortfall + Math.max(0, -r.otherAdjust)

const normsByService = computed(() => {
  const map = new Map<string, { service: ReagentNormView['service']; items: ReagentNormView[] }>()
  for (const n of norms.value) {
    const g = map.get(n.service.id) ?? { service: n.service, items: [] }
    g.items.push(n)
    map.set(n.service.id, g)
  }
  return [...map.values()]
})

// ---- norm editor ----
const editOpen = ref(false)
const editServiceId = ref<string | undefined>()
const editItems = ref<{ reagentId: string; amount: string; medium: boolean; liters: string; gramsPerLiter: string; stage: number }[]>([])
/** Analysis stage names in order (bacteriology: enrichment, plating, confirmation); fewer than 2 = no stages. */
const editStages = ref<string[]>([])
const stageItems = computed(() => editStages.value.map((name, i) => ({ value: i + 1, label: `${i + 1}. ${name || '…'}` })))
const reagents = ref<Reagent[]>([])
const addReagentId = ref<string | undefined>()
const saving = ref(false)
const running = ref(false)
const importOpen = ref(false)
const reagentItems = computed(() => reagents.value.map((r) => ({ value: r.id, label: `${r.name} (${r.unit})` })))
/** The picker loads the first 100 reagents; a norm's own reagent covers the rest. */
const reagentById = (id: string): { name: string; unit: string } | undefined => reagents.value.find((r) => r.id === id) ?? norms.value.find((n) => n.reagent.id === id)?.reagent
async function openEditor(serviceId?: string) {
  await Promise.all([store.loadServices().catch(() => undefined), loadReagents()])
  editServiceId.value = serviceId
  await fillEditor()
  editOpen.value = true
}
async function loadReagents() {
  if (!reagents.value.length) reagents.value = await api.get<Reagent[]>('/reagents', { limit: 100, active: true, sortBy: 'name', sortOrder: 'ASC' })
}
async function fillEditor() {
  editStages.value = []
  if (editServiceId.value) {
    const id = editServiceId.value
    const stages = await api.get<{ position: number; name: string }[]>(`/lab-control/norms/by-service/${id}/stages`)
    if (editServiceId.value === id) editStages.value = stages.map((x) => x.name)
  }
  editItems.value = norms.value
    .filter((n) => n.service.id === editServiceId.value)
    .map((n) => ({
      reagentId: n.reagent.id,
      amount: String(n.amount),
      medium: n.mediumLiters != null,
      liters: n.mediumLiters != null ? String(n.mediumLiters) : '',
      gramsPerLiter: n.powderGramsPerLiter != null ? String(n.powderGramsPerLiter) : '',
      stage: n.stage ?? 1,
    }))
}
function removeStage(idx: number) {
  editStages.value.splice(idx, 1)
  const max = Math.max(1, editStages.value.length)
  for (const i of editItems.value) if (i.stage > idx + 1) i.stage = Math.min(max, i.stage - 1)
}
watch(editServiceId, () => void fillEditor())
watch(addReagentId, (id) => {
  if (id && !editItems.value.some((i) => i.reagentId === id)) editItems.value.push({ reagentId: id, amount: '', medium: false, liters: '', gramsPerLiter: '', stage: 1 })
  addReagentId.value = undefined
})
async function saveNorms() {
  if (!editServiceId.value) return
  type NormItem = ({ amount: number } | { mediumLiters: number; powderGramsPerLiter: number }) & { reagentId: string; stage: number }
  const staged = editStages.value.length > 1
  const items: NormItem[] = editItems.value.map((i) => ({
    reagentId: i.reagentId,
    stage: staged ? i.stage : 1,
    ...(i.medium ? { mediumLiters: Number(i.liters), powderGramsPerLiter: Number(i.gramsPerLiter) } : { amount: Number(i.amount) }),
  }))
  if (editStages.value.some((x) => !x.trim())) {
    toast.add({ title: t('labControl.stages.nameRequired'), color: 'warning' })
    return
  }
  if (items.some((i) => ('amount' in i ? !(i.amount > 0) : !(i.mediumLiters > 0 && i.powderGramsPerLiter > 0)))) {
    toast.add({ title: t('labControl.norms.amountInvalid'), color: 'warning' })
    return
  }
  saving.value = true
  try {
    await api.put(`/lab-control/norms/by-service/${editServiceId.value}`, { items, stages: staged ? editStages.value.map((x) => x.trim()) : [] })
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    editOpen.value = false
    await load()
  } finally {
    saving.value = false
  }
}
/** Dry powder per test in the stock unit (g or kg), as the server computes it; null for other units. */
const mediumDivisor = (unit?: string) => {
  const u = (unit ?? '').trim().toLowerCase().replace(/\.$/, '')
  if (['g', 'gr', 'gramm', 'г', 'гр', 'грамм'].includes(u)) return 1
  if (['kg', 'кг'].includes(u)) return 1000
  return null
}
function mediumAmount(i: { reagentId: string; liters: string; gramsPerLiter: string }) {
  const d = mediumDivisor(reagentById(i.reagentId)?.unit)
  const v = (Number(i.liters) * Number(i.gramsPerLiter)) / (d ?? 1)
  return d && v > 0 ? Math.round(v * 1_000_000) / 1_000_000 : null
}
const normText = (n: ReagentNormView) =>
  (n.stage > 1 ? `${n.stage}) ` : '') +
  (n.mediumLiters != null
    ? `${n.reagent.name}: ${formatQty(n.mediumLiters)} l × ${formatQty(n.powderGramsPerLiter ?? 0)} g/l = ${n.amount} ${n.reagent.unit}`
    : `${n.reagent.name}: ${n.amount} ${n.reagent.unit}`)

async function runNow() {
  running.value = true
  try {
    const r = await api.post<{ days: number; movements: number; shortfalls: number }>('/lab-control/norms/run')
    toast.add({ title: t('labControl.norms.ran', { days: r.days, movements: r.movements }), color: r.shortfalls ? 'warning' : 'success', icon: 'i-lucide-check' })
    await load()
  } finally {
    running.value = false
  }
}
</script>

<template>
  <div class="space-y-4">
    <PageSection v-if="canReport" :title="t('labControl.usage.title')" :description="t('labControl.usage.hint')" icon="i-lucide-flask-conical">
      <template #actions>
        <UInput v-model="range.dateFrom" type="date" size="sm" />
        <UInput v-model="range.dateTo" type="date" size="sm" />
      </template>
      <div v-if="loading && !rows.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-8" /></div>
      <EmptyState v-else-if="!rows.length" icon="i-lucide-flask-conical" :title="t('labControl.usage.empty')" compact />
      <div v-else class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="text-left text-xs text-muted">
            <tr>
              <th class="py-2 pr-3">{{ t('labControl.reagent') }}</th>
              <th class="py-2 pr-3 text-right">{{ t('labControl.usage.opening') }}</th>
              <th class="py-2 pr-3 text-right">{{ t('labControl.usage.received') }}</th>
              <th class="py-2 pr-3 text-right">{{ t('labControl.usage.normUsed') }}</th>
              <th class="py-2 pr-3 text-right">{{ t('labControl.usage.manualUsed') }}</th>
              <th class="py-2 pr-3 text-right">{{ t('labControl.usage.writtenOff') }}</th>
              <th class="py-2 pr-3 text-right">{{ t('labControl.usage.countDiff') }}</th>
              <th class="py-2 pr-3 text-right">{{ t('labControl.usage.closing') }}</th>
              <th class="py-2 pr-3 text-right">{{ t('labControl.usage.loss') }}</th>
              <th class="py-2">{{ t('labControl.usage.lastCount') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr v-for="r in rows" :key="r.reagent.id" :class="{ 'bg-error/5': loss(r) > 0 }">
              <td class="py-2 pr-3">
                <p class="font-medium text-highlighted">{{ r.reagent.name }}</p>
                <p v-if="r.tests || r.controls" class="text-xs text-muted">
                  {{ t('labControl.usage.tests', { n: r.tests }) }}<span v-if="r.controls"> + {{ t('labControl.usage.controls', { n: r.controls }) }}</span>
                </p>
              </td>
              <td class="py-2 pr-3 text-right tabular">{{ formatQty(r.opening) }}</td>
              <td class="py-2 pr-3 text-right tabular text-success">{{ r.received ? `+${formatQty(r.received)}` : '—' }}</td>
              <td class="py-2 pr-3 text-right tabular">{{ r.normUsed ? formatQty(r.normUsed) : '—' }}</td>
              <td class="py-2 pr-3 text-right tabular">{{ r.manualUsed ? formatQty(r.manualUsed) : '—' }}</td>
              <td class="py-2 pr-3 text-right tabular">{{ r.writtenOff ? formatQty(r.writtenOff) : '—' }}</td>
              <td class="py-2 pr-3 text-right tabular" :class="{ 'text-error': r.inventoryDiff + r.otherAdjust < 0 }">
                {{ r.inventoryDiff + r.otherAdjust ? formatQty(r.inventoryDiff + r.otherAdjust) : '—' }}
              </td>
              <td class="py-2 pr-3 text-right tabular font-semibold">{{ formatQty(r.closing) }} <span class="text-xs font-normal text-muted">{{ r.reagent.unit }}</span></td>
              <td class="py-2 pr-3 text-right tabular" :class="{ 'font-semibold text-error': loss(r) > 0 }">{{ loss(r) ? formatQty(loss(r)) : '—' }}</td>
              <td class="py-2 text-xs text-muted">{{ r.lastCountAt ? formatDateTime(r.lastCountAt) : t('labControl.usage.neverCounted') }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </PageSection>

    <PageSection :title="t('labControl.norms.title')" :description="t('labControl.norms.hint')" icon="i-lucide-ruler">
      <template #actions>
        <UButton v-if="canNorms" size="sm" color="neutral" variant="outline" icon="i-lucide-play" :loading="running" :label="t('labControl.norms.runNow')" @click="runNow" />
        <UButton v-if="canNorms" size="sm" color="neutral" variant="outline" icon="i-lucide-file-spreadsheet" :label="t('labControl.import.open')" @click="importOpen = true" />
        <UButton v-if="canNorms" size="sm" icon="i-lucide-plus" :label="t('labControl.norms.add')" @click="openEditor()" />
      </template>
      <EmptyState v-if="!normsByService.length" icon="i-lucide-ruler" :title="t('labControl.norms.empty')" compact />
      <ul v-else class="divide-y divide-default">
        <li v-for="g in normsByService" :key="g.service.id" class="flex items-start justify-between gap-3 py-2">
          <div class="min-w-0">
            <p class="font-medium text-highlighted">{{ g.service.name }} <span class="text-xs text-muted">{{ g.service.code }}</span></p>
            <p class="text-sm text-muted">{{ g.items.map(normText).join(' · ') }}</p>
          </div>
          <UButton v-if="canNorms" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="t('common.edit')" @click="openEditor(g.service.id)" />
        </li>
      </ul>
    </PageSection>

    <NormImportModal v-if="canNorms" v-model:open="importOpen" @imported="load" />

    <UModal v-model:open="editOpen" :title="t('labControl.norms.editTitle')">
      <template #body>
        <div class="space-y-3">
          <UFormField :label="t('labControl.norms.service')" required>
            <USelectMenu v-model="editServiceId" :items="serviceOptions" value-key="value" class="w-full" />
          </UFormField>
          <template v-if="editServiceId">
            <div class="space-y-1 rounded-md bg-elevated/50 p-2">
              <p class="text-sm font-medium">{{ t('labControl.stages.title') }}</p>
              <p class="text-xs text-muted">{{ t('labControl.stages.hint') }}</p>
              <div v-for="(_, idx) in editStages" :key="idx" class="flex items-center gap-2">
                <span class="w-5 text-sm text-muted">{{ idx + 1 }}.</span>
                <UInput v-model="editStages[idx]" :maxlength="100" size="sm" class="flex-1" :placeholder="t('labControl.stages.namePlaceholder')" />
                <UButton size="xs" color="error" variant="ghost" icon="i-lucide-x" :aria-label="t('labControl.remove')" @click="removeStage(idx)" />
              </div>
              <UButton v-if="editStages.length < 10" size="xs" color="neutral" variant="outline" icon="i-lucide-plus" :label="t('labControl.stages.add')" @click="editStages.push('')" />
            </div>
            <div v-for="(i, idx) in editItems" :key="i.reagentId" class="space-y-1 rounded-md border border-default p-2">
              <div class="flex items-center gap-2">
                <span class="min-w-0 flex-1 truncate text-sm">{{ reagentById(i.reagentId)?.name ?? i.reagentId }}</span>
                <USelectMenu v-if="editStages.length > 1" v-model="i.stage" :items="stageItems" value-key="value" size="sm" class="w-36" :aria-label="t('labControl.stages.stage')" />
                <UInput v-if="!i.medium" v-model="i.amount" type="number" min="0" step="0.000001" class="w-36">
                  <template #trailing><span class="text-xs text-muted">{{ reagentById(i.reagentId)?.unit }}</span></template>
                </UInput>
                <UButton color="error" variant="ghost" icon="i-lucide-x" :aria-label="t('labControl.remove')" @click="editItems.splice(idx, 1)" />
              </div>
              <UCheckbox v-model="i.medium" :label="t('labControl.norms.medium')" :disabled="!mediumDivisor(reagentById(i.reagentId)?.unit)" />
              <div v-if="i.medium" class="flex flex-wrap items-center gap-2 text-sm">
                <UInput v-model="i.liters" type="number" min="0" step="0.0001" class="w-28" :placeholder="t('labControl.norms.liters')">
                  <template #trailing><span class="text-xs text-muted">l</span></template>
                </UInput>
                <span>×</span>
                <UInput v-model="i.gramsPerLiter" type="number" min="0" step="0.001" class="w-28" :placeholder="t('labControl.norms.gramsPerLiter')">
                  <template #trailing><span class="text-xs text-muted">g/l</span></template>
                </UInput>
                <span class="text-muted">= {{ mediumAmount(i) ?? '—' }} {{ reagentById(i.reagentId)?.unit }} {{ t('labControl.norms.perTest') }}</span>
              </div>
            </div>
            <p class="text-xs text-muted">{{ t('labControl.norms.mediumHint') }}</p>
            <USelectMenu v-model="addReagentId" :items="reagentItems" value-key="value" :placeholder="t('labControl.norms.addReagent')" class="w-full" />
            <p class="text-xs text-muted">{{ t('labControl.norms.startsTomorrow') }}</p>
          </template>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="editOpen = false" />
          <UButton icon="i-lucide-save" :loading="saving" :disabled="!editServiceId" :label="t('common.save')" @click="saveNorms" />
        </div>
      </template>
    </UModal>
  </div>
</template>
