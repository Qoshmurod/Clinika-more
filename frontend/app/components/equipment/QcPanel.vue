<script setup lang="ts">
import type { EChartsCoreOption } from 'echarts/core'
import type { EquipmentView, QcMaterialView, QcResultView, QcStatus } from '~/types/lab'

/** Internal quality control: control materials, today's value with Westgard rules, Levey-Jennings chart. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDateTime, formatDate } = useDate()
const theme = useChartTheme()

const materials = ref<QcMaterialView[]>([])
const selectedId = ref<string | undefined>()
const selected = computed(() => materials.value.find((m) => m.id === selectedId.value) ?? null)
const results = ref<QcResultView[]>([])
const canEnter = computed(() => auth.can('QC_ENTER', 'QC_MANAGE'))
const canManage = computed(() => auth.can('QC_MANAGE'))
async function load() {
  // those who manage the materials also see the retired ones, to bring one back or look at its chart
  materials.value = await api.get<QcMaterialView[]>('/qc/materials', { active: canManage.value ? undefined : true, limit: 100 })
  if (!selected.value) selectedId.value = (materials.value.find((m) => m.isActive) ?? materials.value[0])?.id
}
async function loadResults() {
  results.value = selectedId.value ? await api.get<QcResultView[]>(`/qc/materials/${selectedId.value}/results`) : []
}
onMounted(load)
watch(selectedId, loadResults)

const value = ref('')
const note = ref('')
const saving = ref(false)
async function addResult() {
  if (!selected.value || value.value.trim() === '') return
  saving.value = true
  try {
    const r = await api.post<QcResultView>(`/qc/materials/${selected.value.id}/results`, { value: Number(value.value.replace(',', '.')), note: note.value.trim() || null })
    toast.add({
      title: t(`equipment.qc.status.${r.status}`),
      description: r.rules.length ? r.rules.join(', ') : undefined,
      color: r.status === 'OK' ? 'success' : r.status === 'WARNING' ? 'warning' : 'error',
      icon: r.status === 'OK' ? 'i-lucide-check' : 'i-lucide-triangle-alert',
    })
    value.value = ''
    note.value = ''
    await Promise.all([load(), loadResults()])
  } finally {
    saving.value = false
  }
}
async function action(r: QcResultView) {
  const res = await confirm({ title: t('equipment.qc.correctiveTitle'), inputLabel: t('equipment.qc.corrective'), inputRequired: true, inputMinLength: 2, inputMaxLength: 500, confirmLabel: t('common.save') })
  if (!res.confirmed) return
  await api.patch(`/qc/results/${r.id}/corrective-action`, { correctiveAction: res.value })
  await loadResults()
}

const chart = computed<EChartsCoreOption>(() => {
  const xs = results.value.map((r) => formatDate(r.measuredAt))
  const line = (v: number, color: string) => ({ type: 'line', data: xs.map(() => v), symbol: 'none', lineStyle: { type: 'dashed', width: 1, color }, silent: true, tooltip: { show: false } })
  return {
    tooltip: { ...theme.tooltip.value, trigger: 'axis' },
    grid: { left: 40, right: 16, top: 16, bottom: 30 },
    xAxis: { type: 'category', data: xs, axisLabel: { color: theme.base.value.muted } },
    yAxis: { type: 'value', min: -4, max: 4, interval: 1, axisLabel: { color: theme.base.value.muted, formatter: (v: number) => (v === 0 ? 'x̄' : `${v > 0 ? '+' : ''}${v}s`) }, splitLine: { lineStyle: { color: theme.base.value.grid } } },
    series: [
      line(3, '#ef4444'), line(-3, '#ef4444'), line(2, '#f59e0b'), line(-2, '#f59e0b'), line(0, '#94a3b8'),
      {
        type: 'line',
        name: t('equipment.qc.z'),
        data: results.value.map((r) => ({ value: Math.max(-4, Math.min(4, r.z)), itemStyle: { color: r.status === 'REJECT' ? '#ef4444' : r.status === 'WARNING' ? '#f59e0b' : '#10b981' } })),
        symbolSize: 8,
        lineStyle: { color: '#6366f1' },
      },
    ],
  }
})

// ---- material form ----
const formOpen = ref(false)
const equipment = ref<EquipmentView[]>([])
const editing = ref<QcMaterialView | null>(null)
const form = reactive({ analyte: '', level: '', lotNumber: '', expiresOn: '', unit: '', targetMean: '', targetSd: '', equipmentId: undefined as string | undefined, isActive: true })
const toNumber = (v: string) => (v.trim() === '' ? Number.NaN : Number(v.trim().replace(',', '.')))
async function openForm(material: QcMaterialView | null) {
  equipment.value = await api.get<EquipmentView[]>('/equipment', { limit: 100 })
  editing.value = material
  Object.assign(form, {
    analyte: material?.analyte ?? '',
    level: material?.level ?? '',
    lotNumber: material?.lotNumber ?? '',
    expiresOn: material?.expiresOn?.slice(0, 10) ?? '',
    unit: material?.unit ?? '',
    targetMean: material ? String(material.targetMean) : '',
    targetSd: material ? String(material.targetSd) : '',
    equipmentId: (material ?? selected.value)?.equipment?.id,
    isActive: material?.isActive ?? true,
  })
  formOpen.value = true
}
const equipmentItems = computed(() => equipment.value.map((e) => ({ value: e.id, label: e.name })))
async function saveMaterial() {
  const targetMean = toNumber(form.targetMean)
  const targetSd = toNumber(form.targetSd)
  if (!form.analyte.trim() || !form.level.trim() || !(targetSd > 0) || !Number.isFinite(targetMean)) {
    toast.add({ title: t('equipment.qc.fillIn'), color: 'warning' })
    return
  }
  saving.value = true
  try {
    const body = {
      analyte: form.analyte.trim(),
      level: form.level.trim(),
      lotNumber: form.lotNumber.trim() || null,
      expiresOn: form.expiresOn || null,
      unit: form.unit.trim() || null,
      targetMean,
      targetSd,
      equipmentId: form.equipmentId ?? null,
      isActive: form.isActive,
    }
    const m = editing.value
      ? await api.patch<QcMaterialView>(`/qc/materials/${editing.value.id}`, body)
      : await api.post<QcMaterialView>('/qc/materials', body)
    formOpen.value = false
    await load()
    selectedId.value = m.id
  } finally {
    saving.value = false
  }
}
const materialItems = computed(() => materials.value.map((m) => ({ value: m.id, label: `${m.analyte} · ${m.level}${m.equipment ? ` · ${m.equipment.name}` : ''}${m.isActive ? '' : ` (${t('common.inactive')})`}` })))
const statusColor: Record<QcStatus, 'success' | 'warning' | 'error'> = { OK: 'success', WARNING: 'warning', REJECT: 'error' }
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-2">
      <USelectMenu v-model="selectedId" :items="materialItems" value-key="value" :placeholder="t('equipment.qc.material')" class="w-full sm:w-96" />
      <div class="flex-1" />
      <UButton v-if="canManage && selected" color="neutral" variant="outline" icon="i-lucide-pencil" :label="t('common.edit')" @click="openForm(selected)" />
      <UButton v-if="canManage" icon="i-lucide-plus" :label="t('equipment.qc.newMaterial')" @click="openForm(null)" />
    </div>
    <EmptyState v-if="!materials.length" icon="i-lucide-target" :title="t('equipment.qc.empty')" :description="t('equipment.qc.emptyHint')" />
    <template v-else-if="selected">
      <p class="text-sm text-muted">
        {{ t('equipment.qc.target', { mean: selected.targetMean, sd: selected.targetSd, unit: selected.unit ?? '' }) }}
        <template v-if="selected.lotNumber"> · {{ t('equipment.qc.lot') }} {{ selected.lotNumber }}</template>
        <template v-if="selected.expiresOn"> · {{ formatDate(selected.expiresOn) }}</template>
      </p>
      <PageSection v-if="canEnter && selected.isActive" :title="t('equipment.qc.enter')" icon="i-lucide-pencil-line">
        <form class="flex flex-wrap items-end gap-2" @submit.prevent="addResult">
          <UFormField :label="t('equipment.qc.value')"><UInput v-model="value" inputmode="decimal" class="w-36" /></UFormField>
          <UFormField :label="t('labControl.note')" class="min-w-48 flex-1"><UInput v-model="note" class="w-full" /></UFormField>
          <UButton type="submit" icon="i-lucide-save" :loading="saving" :label="t('common.save')" />
        </form>
      </PageSection>
      <ChartCard :title="t('equipment.qc.chart')" :description="t('equipment.qc.chartHint')" :option="chart" :empty="!results.length" />
      <PageSection :title="t('equipment.qc.history')">
        <EmptyState v-if="!results.length" icon="i-lucide-list" :title="t('equipment.qc.noResults')" compact />
        <ul v-else class="divide-y divide-default">
          <li v-for="r in [...results].reverse()" :key="r.id" class="flex flex-wrap items-center gap-3 py-2 text-sm">
            <span class="w-36 tabular text-muted">{{ formatDateTime(r.measuredAt) }}</span>
            <span class="w-24 tabular font-semibold">{{ r.value }}</span>
            <span class="w-20 tabular text-muted">z = {{ r.z.toFixed(2) }}</span>
            <UBadge :color="statusColor[r.status]" variant="subtle" :label="r.rules.length ? r.rules.join(', ') : t(`equipment.qc.status.${r.status}`)" />
            <span class="min-w-0 flex-1 truncate text-xs text-muted">{{ r.correctiveAction ? `${t('equipment.qc.corrective')}: ${r.correctiveAction}` : (r.note ?? '') }}</span>
            <UButton v-if="r.status === 'REJECT' && !r.correctiveAction && canEnter" size="xs" color="error" variant="soft" :label="t('equipment.qc.addCorrective')" @click="action(r)" />
          </li>
        </ul>
      </PageSection>
    </template>
    <UModal v-model:open="formOpen" :title="editing ? t('equipment.qc.editMaterial') : t('equipment.qc.newMaterial')">
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField :label="t('equipment.qc.analyte')" required><UInput v-model="form.analyte" class="w-full" /></UFormField>
          <UFormField :label="t('equipment.qc.level')" required><UInput v-model="form.level" class="w-full" placeholder="1" /></UFormField>
          <UFormField :label="t('equipment.qc.mean')" required><UInput v-model="form.targetMean" inputmode="decimal" class="w-full" /></UFormField>
          <UFormField :label="t('equipment.qc.sd')" required><UInput v-model="form.targetSd" inputmode="decimal" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.reports.unit')"><UInput v-model="form.unit" class="w-full" /></UFormField>
          <UFormField :label="t('equipment.qc.lot')"><UInput v-model="form.lotNumber" class="w-full" /></UFormField>
          <UFormField :label="t('equipment.qc.expires')"><UInput v-model="form.expiresOn" type="date" class="w-full" /></UFormField>
          <UFormField :label="t('equipment.qc.analyzer')"><USelectMenu v-model="form.equipmentId" :items="equipmentItems" value-key="value" clear class="w-full" /></UFormField>
          <USwitch v-if="editing" v-model="form.isActive" :label="t('common.active')" :description="t('equipment.qc.activeHint')" class="sm:col-span-2" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="formOpen = false" />
          <UButton icon="i-lucide-save" :loading="saving" :label="t('common.save')" @click="saveMaterial" />
        </div>
      </template>
    </UModal>
  </div>
</template>
