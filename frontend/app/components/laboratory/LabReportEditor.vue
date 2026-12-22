<script setup lang="ts">
import type { LabReportView, ResultFlag } from '~/types/lab'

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
const { formatDateTime } = useDate()

const report = ref<LabReportView | null>(null)
const values = reactive<Record<string, string>>({})
const conclusion = ref('')
const busy = ref(false)
async function load() {
  if (!props.reportId) return
  report.value = await api.get<LabReportView>(`/lab-reports/${props.reportId}`)
  for (const k of Object.keys(values)) delete values[k]
  for (const v of report.value.values) values[v.testId] = v.valueNumeric !== null ? String(v.valueNumeric) : (v.valueText ?? '')
  conclusion.value = report.value.conclusion ?? ''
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

async function save(silent = false) {
  if (!report.value) return
  busy.value = true
  try {
    report.value = await api.put<LabReportView>(`/lab-reports/${report.value.id}`, {
      conclusion: conclusion.value.trim() || null,
      values: report.value.values.map((v) => ({ testId: v.testId, value: String(values[v.testId] ?? '').trim() || null })),
    })
    if (!silent) toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    emit('changed')
  } finally {
    busy.value = false
  }
}
async function submit() {
  await save(true)
  if (!report.value) return
  busy.value = true
  try {
    report.value = await api.post<LabReportView>(`/lab-reports/${report.value.id}/submit`)
    toast.add({ title: t('laboratory.reports.submitted'), color: 'success', icon: 'i-lucide-send' })
    emit('changed')
  } finally {
    busy.value = false
  }
}
async function approve() {
  if (!report.value) return
  busy.value = true
  try {
    report.value = await api.post<LabReportView>(`/lab-reports/${report.value.id}/approve`)
    toast.add({ title: t('laboratory.reports.approved'), color: 'success', icon: 'i-lucide-badge-check' })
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
          <UBadge v-if="report.abnormalCount" color="warning" variant="subtle" :label="t('laboratory.reports.abnormal', { n: report.abnormalCount })" />
          <span v-if="report.submittedAt" class="text-muted">{{ t('laboratory.reports.submittedBy', { name: userName(report.submittedBy), at: formatDateTime(report.submittedAt) }) }}</span>
          <span v-if="report.approvedAt" class="text-muted">· {{ t('laboratory.reports.approvedBy', { name: userName(report.approvedBy), at: formatDateTime(report.approvedAt) }) }}</span>
        </div>
        <UAlert v-if="report.returnReason && report.status === 'DRAFT'" color="warning" variant="subtle" icon="i-lucide-undo-2" :title="t('laboratory.reports.returned')" :description="report.returnReason" />
        <EmptyState v-if="!report.values.length" icon="i-lucide-list" :title="t('laboratory.reports.noTests')" :description="t('laboratory.reports.noTestsHint')" compact />
        <table v-else class="w-full text-sm">
          <thead class="text-left text-xs text-muted">
            <tr>
              <th class="py-1 pr-2">{{ t('laboratory.reports.test') }}</th>
              <th class="py-1 pr-2">{{ t('laboratory.reports.value') }}</th>
              <th class="py-1 pr-2">{{ t('laboratory.reports.unit') }}</th>
              <th class="py-1">{{ t('laboratory.reports.reference') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr v-for="v in report.values" :key="v.testId">
              <td class="py-1.5 pr-2"><span class="font-medium">{{ v.testName }}</span> <span class="text-xs text-muted">{{ v.testCode }}</span></td>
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
              <td class="py-1.5 tabular text-muted">{{ ref_(v) }}</td>
            </tr>
          </tbody>
        </table>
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
            <UButton icon="i-lucide-send" :loading="busy" :label="t('laboratory.reports.submit')" @click="submit" />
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
