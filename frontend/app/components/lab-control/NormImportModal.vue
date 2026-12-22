<script setup lang="ts">
import type { Reagent } from '~/types/api'
import type { NormImportBlock, NormImportLine, NormImportPreview } from '~/types/lab'

/**
 * Norms from a lab workbook: file → preview (nothing changes) → a person checks each block's service and each line's
 * reagent → apply. The server validates again, writes all services in one transaction and audit-logs the file hash.
 */
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ imported: [] }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { upload, uploading, checkSize } = useUpload()
const { store, serviceOptions } = useLookupOptions()

interface LineDraft {
  line: NormImportLine
  on: boolean
  reagentId?: string
}
interface BlockDraft {
  block: NormImportBlock
  on: boolean
  serviceId?: string
  mode: 'merge' | 'replace'
  lines: LineDraft[]
}

const file = ref<File | null>(null)
const preview = ref<NormImportPreview | null>(null)
const drafts = ref<BlockDraft[]>([])
const reagents = ref<Reagent[]>([])
const applying = ref(false)
const confirmOpen = ref(false)
const onlyMatched = ref(true)

watch(open, (isOpen) => {
  if (!isOpen) return
  file.value = null
  preview.value = null
  drafts.value = []
})
watch(file, () => {
  preview.value = null
  drafts.value = []
})

const reagentItems = computed(() => reagents.value.map((r) => ({ value: r.id, label: `${r.name} (${r.unit})` })))
const reagentById = (id?: string) => reagents.value.find((r) => r.id === id)
const MEDIUM_UNITS = ['g', 'gr', 'gramm', 'г', 'гр', 'грамм', 'kg', 'кг']
const isMediumUnit = (unit?: string) => MEDIUM_UNITS.includes((unit ?? '').trim().toLowerCase().replace(/\.$/, ''))

async function check() {
  if (!file.value) {
    toast.add({ title: t('labControl.import.fileRequired'), color: 'warning', icon: 'i-lucide-circle-alert' })
    return
  }
  if (!checkSize(file.value)) return
  const form = new FormData()
  form.append('file', file.value)
  const [p] = await Promise.all([
    upload<NormImportPreview>('/lab-control/norms/import/preview', form),
    store.loadServices().catch(() => undefined),
    reagents.value.length ? Promise.resolve() : api.get<Reagent[]>('/reagents', { limit: 100, active: true, sortBy: 'name', sortOrder: 'ASC' }).then((r) => (reagents.value = r)),
  ])
  preview.value = p
  onlyMatched.value = p.blocks.some((b) => b.service)
  drafts.value = p.blocks.map((b) => ({
    block: b,
    on: !!b.service,
    serviceId: b.service?.id,
    mode: 'merge',
    lines: b.lines.map((l) => ({ line: l, on: !!l.reagent && !l.warnings.includes('MEDIUM_UNIT') && !l.warnings.includes('LITERS_SUSPICIOUS'), reagentId: l.reagent?.id })),
  }))
}

/** Per-test amount for the chosen reagent, as the server will compute it. */
function perTest(d: LineDraft): number | null {
  const r = reagentById(d.reagentId)
  if (!r) return null
  if (d.line.mediumLiters != null && d.line.powderGramsPerLiter != null) {
    const u = r.unit.trim().toLowerCase().replace(/\.$/, '')
    const div = ['kg', 'кг'].includes(u) ? 1000 : isMediumUnit(u) ? 1 : null
    return div ? Math.round(((d.line.mediumLiters * d.line.powderGramsPerLiter) / div) * 1e6) / 1e6 : null
  }
  return d.line.amount
}
const lineProblem = (d: LineDraft) => (d.on && d.reagentId && perTest(d) === null ? t('labControl.import.warn.MEDIUM_UNIT') : null)

const chosen = computed(() =>
  drafts.value
    .filter((d) => d.on && d.serviceId)
    .map((d) => ({ d, lines: d.lines.filter((l) => l.on && l.reagentId && perTest(l) !== null) }))
    .filter((x) => x.lines.length),
)
const visible = computed(() => (onlyMatched.value ? drafts.value.filter((d) => d.block.service) : drafts.value))
const duplicateServices = computed(() => {
  const ids = chosen.value.map((c) => c.d.serviceId)
  return ids.filter((id, i) => ids.indexOf(id) !== i)
})
const duplicateReagent = (d: BlockDraft) => {
  const ids = d.lines.filter((l) => l.on && l.reagentId).map((l) => l.reagentId)
  return ids.some((id, i) => ids.indexOf(id) !== i)
}
const serviceName = (id?: string) => serviceOptions.value.find((s) => s.value === id)?.label ?? id

function askApply() {
  if (!chosen.value.length) {
    toast.add({ title: t('labControl.import.nothingChosen'), color: 'warning' })
    return
  }
  if (duplicateServices.value.length || chosen.value.some((c) => duplicateReagent(c.d))) {
    toast.add({ title: t('labControl.import.duplicates'), color: 'warning' })
    return
  }
  confirmOpen.value = true
}

async function apply() {
  if (!preview.value) return
  applying.value = true
  try {
    const body = {
      fileName: preview.value.fileName,
      sha256: preview.value.sha256,
      services: chosen.value.map(({ d, lines }) => ({
        serviceId: d.serviceId!,
        mode: d.mode,
        items: lines.map((l) =>
          l.line.mediumLiters != null && l.line.powderGramsPerLiter != null
            ? { reagentId: l.reagentId!, mediumLiters: l.line.mediumLiters, powderGramsPerLiter: l.line.powderGramsPerLiter }
            : { reagentId: l.reagentId!, amount: perTest(l)! },
        ),
      })),
    }
    const r = await api.post<{ services: number; norms: number }>('/lab-control/norms/import/apply', body)
    toast.add({ title: t('labControl.import.done', { services: r.services, norms: r.norms }), color: 'success', icon: 'i-lucide-check' })
    confirmOpen.value = false
    open.value = false
    emit('imported')
  } finally {
    applying.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="t('labControl.import.title')" :description="t('labControl.import.hint')" :ui="{ content: 'sm:max-w-5xl' }">
    <template #body>
      <div class="space-y-4">
        <div class="flex flex-wrap items-end gap-2">
          <UFormField :label="t('labControl.import.file')" class="min-w-64 flex-1">
            <UFileUpload v-model="file" accept=".xlsx,.xls" :file-image="false" layout="list" icon="i-lucide-sheet" :label="t('labControl.import.drop')" class="w-full" />
          </UFormField>
          <UButton icon="i-lucide-scan-search" :loading="uploading" :label="t('labControl.import.check')" @click="check" />
        </div>

        <template v-if="preview">
          <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p class="text-muted">{{ t('labControl.import.found', { n: preview.blocks.length, matched: preview.blocks.filter((b) => b.service).length }) }}</p>
            <USwitch v-model="onlyMatched" :label="t('labControl.import.onlyMatched')" />
          </div>
          <UAlert color="info" variant="subtle" icon="i-lucide-info" :title="t('labControl.import.reviewHint')" />
          <div v-for="d in visible" :key="d.block.key" class="rounded-md border border-default p-3" :class="{ 'opacity-60': !d.on }">
            <div class="flex flex-wrap items-start gap-3">
              <UCheckbox v-model="d.on" class="mt-1" :aria-label="d.block.title" />
              <div class="min-w-0 flex-1">
                <p class="font-medium text-highlighted">{{ d.block.title }}</p>
                <p class="text-xs text-muted">
                  {{ d.block.sheet }}, {{ t('labControl.import.row', { n: d.block.sourceRow }) }}
                  <span v-if="d.block.alsoIn.length"> · {{ t('labControl.import.alsoIn', { n: d.block.alsoIn.length }) }}</span>
                  · {{ d.block.kind === 'medium' ? t('labControl.import.kindMedium') : t('labControl.import.kindStandard') }}
                </p>
              </div>
              <USelectMenu v-model="d.serviceId" :items="serviceOptions" value-key="value" class="w-72" :placeholder="t('labControl.import.pickService')" @update:model-value="(v: unknown) => v && (d.on = true)" />
              <USelect
                v-model="d.mode"
                :items="[
                  { value: 'merge', label: t('labControl.import.merge') },
                  { value: 'replace', label: t('labControl.import.replace') },
                ]"
                class="w-44"
              />
            </div>
            <p v-if="d.on && d.block.service && d.serviceId === d.block.service.id && d.block.service.currentNorms" class="mt-1 text-xs text-warning">
              {{ t('labControl.import.hasNorms', { n: d.block.service.currentNorms }) }}
            </p>
            <table v-if="d.on" class="mt-2 w-full text-xs">
              <thead class="text-left text-muted">
                <tr>
                  <th class="w-6" />
                  <th class="py-1 pr-2">{{ t('labControl.import.inFile') }}</th>
                  <th class="py-1 pr-2">{{ t('labControl.import.value') }}</th>
                  <th class="py-1 pr-2">{{ t('labControl.reagent') }}</th>
                  <th class="py-1 text-right">{{ t('labControl.norms.perTest') }}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="(l, i) in d.lines" :key="i" :class="{ 'opacity-50': !l.on }">
                  <td class="py-1"><UCheckbox v-model="l.on" :aria-label="l.line.name" /></td>
                  <td class="py-1 pr-2">
                    {{ l.line.name }}
                    <UBadge v-for="w in l.line.warnings.filter((x) => x !== 'MEDIUM_UNIT')" :key="w" color="warning" variant="subtle" size="sm" class="ml-1">{{ t(`labControl.import.warn.${w}`) }}</UBadge>
                  </td>
                  <td class="py-1 pr-2 tabular">
                    <template v-if="l.line.mediumLiters != null">{{ l.line.mediumLiters }} l × {{ l.line.powderGramsPerLiter }} g/l</template>
                    <template v-else>{{ l.line.amount }} {{ l.line.unit }}</template>
                  </td>
                  <td class="py-1 pr-2">
                    <USelectMenu v-model="l.reagentId" :items="reagentItems" value-key="value" size="xs" class="w-64" :placeholder="t('labControl.import.pickReagent')" @update:model-value="(v: unknown) => v && (l.on = true)" />
                  </td>
                  <td class="py-1 text-right tabular" :class="{ 'text-error': lineProblem(l) }">
                    {{ lineProblem(l) ?? (perTest(l) !== null ? `${perTest(l)} ${reagentById(l.reagentId)?.unit ?? ''}` : '—') }}
                  </td>
                </tr>
              </tbody>
            </table>
            <p v-if="d.on && duplicateReagent(d)" class="mt-1 text-xs text-error">{{ t('labControl.import.duplicates') }}</p>
          </div>
        </template>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full items-center justify-between gap-2">
        <p class="text-sm text-muted">{{ preview ? t('labControl.import.chosen', { services: chosen.length, norms: chosen.reduce((n, c) => n + c.lines.length, 0) }) : '' }}</p>
        <div class="flex gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-file-check" :disabled="!chosen.length" :label="t('labControl.import.apply')" @click="askApply" />
        </div>
      </div>
    </template>
  </UModal>

  <UModal v-model:open="confirmOpen" :title="t('labControl.import.confirmTitle')">
    <template #body>
      <p class="mb-2 text-sm">{{ t('labControl.import.confirmText') }}</p>
      <ul class="max-h-64 space-y-1 overflow-y-auto text-sm">
        <li v-for="c in chosen" :key="c.d.block.key">
          <span class="font-medium">{{ serviceName(c.d.serviceId) }}</span>: {{ c.lines.length }}
          <span class="text-muted">({{ c.d.mode === 'replace' ? t('labControl.import.replace') : t('labControl.import.merge') }})</span>
        </li>
      </ul>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="confirmOpen = false" />
        <UButton icon="i-lucide-check" :loading="applying" :label="t('labControl.import.apply')" @click="apply" />
      </div>
    </template>
  </UModal>
</template>
