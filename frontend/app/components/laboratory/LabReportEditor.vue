<script setup lang="ts">
import type { IsolateView, LabReportView, ResultFlag } from '~/types/lab'

/**
 * One structured result: the laborant types the values (flags are worked out by the server), sends it for approval;
 * the lab head approves (the PDF with a QR code goes to the patient), returns it or revokes an approved one.
 */
const props = defineProps<{ reportId: string | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDate, formatDateTime } = useDate()

const report = ref<LabReportView | null>(null)
const values = reactive<Record<string, string>>({})
const conclusion = ref('')
const isolates = ref<IsolateView[]>([])
const standard = ref('')
const busy = ref(false)
function show(r: LabReportView) {
  report.value = r
  for (const k of Object.keys(values)) delete values[k]
  for (const v of r.values) values[v.testId] = v.valueNumeric !== null ? String(v.valueNumeric) : (v.valueText ?? '')
  conclusion.value = r.conclusion ?? ''
  isolates.value = JSON.parse(JSON.stringify(r.isolates)) as IsolateView[]
  standard.value = r.sensitivityStandard ?? ''
}
async function load() {
  if (props.reportId) show(await api.get<LabReportView>(`/lab-reports/${props.reportId}`))
}
watch(open, (o) => {
  if (o) void load()
})

const canEnter = computed(() => auth.can('LAB_REPORTS_ENTER') && report.value?.status === 'DRAFT')
const canApprove = computed(() => auth.can('LAB_REPORTS_APPROVE'))
const sameAuthor = computed(() => !auth.isSuperAdmin && (report.value?.submittedBy?.id === auth.user?.id || report.value?.createdBy?.id === auth.user?.id))

const flagColor: Record<ResultFlag, string> = { N: '', L: 'text-info', H: 'text-warning', LL: 'text-error font-bold', HH: 'text-error font-bold', A: 'text-warning font-semibold' }
const flagMark: Record<ResultFlag, string> = { N: '', L: '↓', H: '↑', LL: '↓↓', HH: '↑↑', A: '!' }
const ref_ = (v: LabReportView['values'][number]) =>
  v.refText ?? (v.refLow !== null || v.refHigh !== null ? `${v.refLow ?? ''} – ${v.refHigh ?? ''}` : '—')

const hasPrevious = computed(() => report.value?.values.some((v) => v.previous) ?? false)
const deltas = computed(() => Object.fromEntries((report.value?.values ?? []).map((v) => [v.testId, deltaOf(String(values[v.testId] ?? ''), v.previous)])))
const signed = (n: number) => `${n > 0 ? '+' : ''}${n}`
function deltaText(testId: string) {
  const d = deltas.value[testId]
  if (!d) return ''
  if (d.change === null) return t('laboratory.delta.otherAnswer')
  return d.percent === null ? signed(d.change) : `${signed(d.change)} (${signed(Math.round(d.percent))}%)`
}
/** Asks once more when a value is far from the previous one; true to go on. */
async function deltasAccepted(confirmLabel: string) {
  const large = report.value?.values.filter((v) => deltas.value[v.testId]?.isLarge) ?? []
  if (!large.length) return true
  const lines = large.map((v) => `${v.testName}: ${v.previous?.valueNumeric ?? v.previous?.valueText} → ${values[v.testId]}`)
  return (await confirm({ title: t('laboratory.delta.confirm'), description: lines.join('; '), color: 'warning', confirmLabel })).confirmed
}
const runsOf = (testId: string) => report.value?.runs.filter((r) => r.testId === testId) ?? []

async function save(silent = false) {
  if (!report.value) return
  busy.value = true
  try {
    show(await api.put<LabReportView>(`/lab-reports/${report.value.id}`, {
      conclusion: conclusion.value.trim() || null,
      values: report.value.values.map((v) => ({ testId: v.testId, value: String(values[v.testId] ?? '').trim() || null })),
      sensitivityStandard: standard.value.trim() || null,
      isolates: isolates.value.map(({ organismId, quantity, note, sensitivities }) => ({ organismId, quantity, note, sensitivities: sensitivities.map(({ antibioticId, zoneMm, mic, category }) => ({ antibioticId, zoneMm, mic, category })) })),
    }))
    if (!silent) toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    emit('changed')
  } finally {
    busy.value = false
  }
}
async function submit(preliminary = false) {
  if (!(await deltasAccepted(t('laboratory.reports.submit')))) return
  await save(true)
  if (!report.value) return
  busy.value = true
  try {
    show(await api.post<LabReportView>(`/lab-reports/${report.value.id}/submit`, { preliminary }))
    toast.add({ title: t('laboratory.reports.submitted'), color: 'success', icon: 'i-lucide-send' })
    emit('changed')
  } finally {
    busy.value = false
  }
}
async function approve() {
  if (!report.value || !(await deltasAccepted(t('laboratory.reports.approve')))) return
  busy.value = true
  try {
    const preliminary = report.value.isPreliminary
    show(await api.post<LabReportView>(`/lab-reports/${report.value.id}/approve`))
    toast.add({ title: t(preliminary ? 'laboratory.microbiology.preliminaryDone' : 'laboratory.reports.approved'), color: 'success', icon: 'i-lucide-badge-check' })
    emit('changed')
  } finally {
    busy.value = false
  }
}
async function withReason(action: 'return' | 'revoke') {
  if (!report.value) return
  const r = await confirm({
    title: t(`laboratory.reports.${action}Title`),
    description: action === 'revoke' ? t('laboratory.reports.revokeHint') : undefined,
    color: action === 'revoke' ? 'error' : 'warning',
    inputLabel: t('laboratory.reports.reason'),
    inputRequired: true,
    inputMinLength: 2,
    inputMaxLength: 500,
    confirmLabel: t(`laboratory.reports.${action}`),
  })
  if (!r.confirmed) return
  report.value = await api.post<LabReportView>(`/lab-reports/${report.value.id}/${action}`, { reason: r.value })
  emit('changed')
  await load()
}
const preview = () => report.value && api.openBlob(`/lab-reports/${report.value.id}/pdf`)
const statusColor = { DRAFT: 'neutral', SUBMITTED: 'warning', APPROVED: 'success' } as const
const userName = (u: { firstName: string; lastName: string } | null) => (u ? `${u.lastName} ${u.firstName}` : '—')
</script>

<template>
  <UModal v-model:open="open" :title="report?.title ?? t('laboratory.reports.result')" :description="report ? `${personName(report.patient, true)} · ${report.patient.patientCode}` : ''" :ui="{ content: 'sm:max-w-3xl' }">
    <template #body>
      <div v-if="!report" class="space-y-2"><USkeleton v-for="i in 6" :key="i" class="h-9" /></div>
      <div v-else class="space-y-4">
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <UBadge :color="statusColor[report.status]" variant="subtle" :label="t(`laboratory.reports.status.${report.status}`)" />
          <UBadge v-if="report.isPreliminary" color="info" variant="subtle" :label="t('laboratory.microbiology.preliminary')" />
          <UBadge v-if="report.abnormalCount" color="warning" variant="subtle" :label="t('laboratory.reports.abnormal', { n: report.abnormalCount })" />
          <span v-if="report.submittedAt" class="text-muted">{{ t('laboratory.reports.submittedBy', { name: userName(report.submittedBy), at: formatDateTime(report.submittedAt) }) }}</span>
          <span v-if="report.approvedAt" class="text-muted">· {{ t('laboratory.reports.approvedBy', { name: userName(report.approvedBy), at: formatDateTime(report.approvedAt) }) }}</span>
        </div>
        <UAlert v-if="report.returnReason && report.status === 'DRAFT'" color="warning" variant="subtle" icon="i-lucide-undo-2" :title="t('laboratory.reports.returned')" :description="report.returnReason" />
        <UAlert v-if="report.critical && report.critical.state !== 'WITHDRAWN'" :color="report.critical.state === 'OPEN' ? 'error' : 'success'" variant="subtle" icon="i-lucide-siren" :title="t(report.critical.state === 'OPEN' ? 'critical.editorOpen' : 'critical.editorDone')">
          <template #description><CriticalEvents :events="report.critical.events" /></template>
        </UAlert>
        <div v-if="report.preliminaries.length" class="flex flex-wrap items-center gap-2 text-sm">
          <span class="text-muted">{{ t('laboratory.microbiology.preliminaryIssued') }}:</span>
          <UButton v-for="p in report.preliminaries" :key="p.id" size="xs" color="neutral" variant="outline" icon="i-lucide-file-text" :label="formatDateTime(p.issuedAt)" @click="api.openBlob(`/lab-reports/${report.id}/preliminaries/${p.id}/pdf`)" />
        </div>
        <EmptyState v-if="!report.values.length && !report.isolates.length" icon="i-lucide-list" :title="t('laboratory.reports.noTests')" :description="t('laboratory.reports.noTestsHint')" compact />
        <table v-if="report.values.length" class="w-full text-sm">
          <thead class="text-left text-xs text-muted">
            <tr>
              <th class="py-1 pr-2">{{ t('laboratory.reports.test') }}</th>
              <th class="py-1 pr-2">{{ t('laboratory.reports.value') }}</th>
              <th class="py-1 pr-2">{{ t('laboratory.reports.unit') }}</th>
              <th class="py-1 pr-2">{{ t('laboratory.reports.reference') }}</th>
              <th v-if="hasPrevious" class="py-1">{{ t('laboratory.delta.previous') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr v-for="v in report.values" :key="v.testId">
              <td class="py-1.5 pr-2"><span class="font-medium">{{ v.testName }}</span> <span class="text-xs text-muted">{{ v.testCode }}</span>
                <span v-for="r in runsOf(v.testId)" :key="r.runId" class="block text-xs" :class="r.answer === (values[v.testId] ?? '') ? 'text-muted' : 'text-warning'">{{ t('runs.fromRun', { number: r.runNumber, assay: r.assayName, answer: r.answer }) }}<template v-if="r.kitLot">, {{ t('runs.kitLot') }}: {{ r.kitLot }}</template></span>
                <ExternalSourceLine :sources="report.external" :test-id="v.testId" />
              </td>
              <td class="py-1.5 pr-2">
                <template v-if="canEnter">
                  <USelect v-if="v.resultType === 'OPTION'" v-model="values[v.testId]" :items="v.options" class="w-40" />
                  <UInput v-else v-model="values[v.testId]" :inputmode="v.resultType === 'NUMBER' ? 'decimal' : 'text'" class="w-40" />
                </template>
                <span v-else class="tabular" :class="v.flag ? flagColor[v.flag] : ''">
                  {{ v.valueNumeric ?? v.valueText ?? '—' }} {{ v.flag ? flagMark[v.flag] : '' }}
                </span>
              </td>
              <td class="py-1.5 pr-2 text-muted">{{ v.unit ?? '' }}</td>
              <td class="py-1.5 pr-2 tabular text-muted">{{ ref_(v) }}</td>
              <td v-if="hasPrevious" class="py-1.5 tabular">
                <template v-if="v.previous">
                  {{ v.previous.valueNumeric ?? v.previous.valueText }}<template v-if="(v.previous.unit ?? '') !== (v.unit ?? '')"> {{ v.previous.unit }}</template>
                  <span class="block text-xs text-muted">{{ formatDate(v.previous.date) }}</span>
                  <span v-if="deltas[v.testId]" class="flex items-center gap-1 text-xs" :class="deltas[v.testId]?.isLarge ? 'font-semibold text-warning' : 'text-muted'">
                    <UIcon v-if="deltas[v.testId]?.isLarge" name="i-lucide-triangle-alert" class="size-3.5" :aria-label="t('laboratory.delta.large')" />{{ deltaText(v.testId) }}
                  </span>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
        <ReportIsolates v-if="canEnter || report.isolates.length" :key="`${report.id}-${canEnter}`" v-model="isolates" v-model:standard="standard" :disabled="!canEnter" />
        <UFormField :label="t('laboratory.reports.conclusion')">
          <UTextarea v-model="conclusion" :rows="2" :maxlength="2000" :disabled="!canEnter" class="w-full" />
        </UFormField>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap justify-between gap-2">
        <UButton color="neutral" variant="outline" icon="i-lucide-file-text" :label="t('laboratory.reports.pdf')" :disabled="!report" @click="preview" />
        <div class="flex flex-wrap gap-2">
          <template v-if="canEnter">
            <UButton color="neutral" variant="ghost" icon="i-lucide-save" :loading="busy" :label="t('common.save')" @click="save()" />
            <UTooltip :text="t('laboratory.microbiology.preliminaryHint')">
              <UButton color="info" variant="soft" icon="i-lucide-hourglass" :loading="busy" :label="t('laboratory.microbiology.submitPreliminary')" @click="submit(true)" />
            </UTooltip>
            <UButton icon="i-lucide-send" :loading="busy" :label="t('laboratory.reports.submit')" @click="submit()" />
          </template>
          <template v-if="canApprove && report?.status === 'SUBMITTED'">
            <UButton color="warning" variant="outline" icon="i-lucide-undo-2" :label="t('laboratory.reports.return')" @click="withReason('return')" />
            <UTooltip :text="sameAuthor ? t('laboratory.reports.notYourself') : ''">
              <UButton color="success" icon="i-lucide-badge-check" :loading="busy" :disabled="sameAuthor" :label="t('laboratory.reports.approve')" @click="approve" />
            </UTooltip>
          </template>
          <UButton v-if="canApprove && report?.status === 'APPROVED'" color="error" variant="outline" icon="i-lucide-rotate-ccw" :label="t('laboratory.reports.revoke')" @click="withReason('revoke')" />
        </div>
      </div>
    </template>
  </UModal>
</template>
