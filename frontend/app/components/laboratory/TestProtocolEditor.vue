<script setup lang="ts">
import type { LinkedServiceRow, ProtocolValueView, TestProtocolView } from '~/types/lab'

/** One test protocol: the laborant enters results, the server compares them with the requirements, the lab head approves. */
const props = defineProps<{ protocolId: string | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDateTime, isoDate } = useDate()

const HEADER = ['objectDocument', 'methodDocument', 'marking', 'conditions', 'testedFrom', 'testedTo', 'note'] as const
type Header = (typeof HEADER)[number]
const protocol = ref<TestProtocolView | null>(null)
const form = reactive<Record<Header, string>>({ objectDocument: '', methodDocument: '', marking: '', conditions: '', testedFrom: '', testedTo: '', note: '' })
const values = reactive<Record<string, string>>({})
const services = ref<LinkedServiceRow[]>([])
const busy = ref(false)

const savedServices = (p: TestProtocolView): LinkedServiceRow[] => p.services.map(({ serviceId, quantity, stage }) => ({ serviceId, quantity, stage }))
function show(p: TestProtocolView) {
  protocol.value = p
  for (const k of HEADER) form[k] = p[k] ?? ''
  for (const k of Object.keys(values)) delete values[k]
  for (const v of p.values) values[v.testId] = v.value ?? ''
  services.value = savedServices(p)
}
watch(open, async (o) => {
  if (!o || !props.protocolId) return
  protocol.value = null
  show(await api.get<TestProtocolView>(`/test-protocols/${props.protocolId}`))
})

const canEnter = computed(() => auth.can('LAB_REPORTS_ENTER') && protocol.value?.status === 'DRAFT')
const canApprove = computed(() => auth.can('LAB_REPORTS_APPROVE'))
const sameAuthor = computed(() => !auth.isSuperAdmin && protocol.value?.submittedBy?.id === auth.user?.id)
const statusColor = { DRAFT: 'neutral', SUBMITTED: 'warning', APPROVED: 'success' } as const
const userName = (u: { firstName: string; lastName: string } | null) => (u ? `${u.lastName} ${u.firstName}` : '—')
const conformity = (v: ProtocolValueView) =>
  v.conforms === null ? { label: '—', class: 'text-muted' } : v.conforms ? { label: t('laboratory.protocols.meets'), class: 'text-success' } : { label: t('laboratory.protocols.fails'), class: 'font-semibold text-error' }
/** The server judges saved values; an edited one has no verdict until it is saved. */
const edited = (v: ProtocolValueView) => (values[v.testId] ?? '').trim() !== (v.value ?? '')

async function run(action: () => Promise<TestProtocolView>, message?: string) {
  busy.value = true
  try {
    show(await action())
    if (message) toast.add({ title: message, color: 'success', icon: 'i-lucide-check' })
    emit('changed')
  } finally {
    busy.value = false
  }
}
const url = () => `/test-protocols/${protocol.value!.id}`
/** Analyses of a finished day are already written off: a change is re-counted at once and needs a reason. */
async function putServices() {
  const p = protocol.value!
  const saved = savedServices(p)
  const same = (a: LinkedServiceRow, b?: LinkedServiceRow) => a.quantity === b?.quantity && a.stage === b.stage
  const touched = [
    ...saved.filter((a) => !same(a, services.value.find((b) => b.serviceId === a.serviceId))).map((a) => a.serviceId),
    ...services.value.filter((a) => !saved.some((b) => b.serviceId === a.serviceId)).map((a) => a.serviceId),
  ]
  if (!touched.length) return true
  let reason: string | null = null
  if (p.services.some((s) => touched.includes(s.serviceId) && s.day < isoDate())) {
    const r = await confirm({
      title: t('laboratory.linkedServices.reasonTitle'),
      description: t('laboratory.linkedServices.reasonHint'),
      color: 'warning',
      inputLabel: t('laboratory.reports.reason'),
      inputRequired: true,
      inputMinLength: 3,
      inputMaxLength: 300,
      confirmLabel: t('common.save'),
    })
    if (!r.confirmed) return false
    reason = r.value ?? null
  }
  protocol.value = await api.put<TestProtocolView>(`${url()}/services`, { services: services.value, reason })
  return true
}
const putRest = () => api.put<TestProtocolView>(url(), { ...form, values: protocol.value!.values.map((v) => ({ testId: v.testId, value: values[v.testId] ?? '' })) })
/** false = the reason dialog was closed; nothing is sent then. */
async function saveThen(action: () => Promise<TestProtocolView>, message?: string) {
  busy.value = true
  try {
    if (!(await putServices())) return false
  } finally {
    busy.value = false
  }
  await run(action, message)
  return true
}
const save = () => saveThen(putRest, t('labControl.saved'))
const submit = () =>
  saveThen(async () => {
    show(await putRest())
    return api.post<TestProtocolView>(`${url()}/submit`)
  }, t('laboratory.reports.submitted'))
const approve = () => run(() => api.post<TestProtocolView>(`${url()}/approve`), t('laboratory.protocols.approved'))
async function withReason(action: 'return' | 'revoke') {
  const r = await confirm({
    title: t(`laboratory.protocols.${action}Title`),
    description: action === 'revoke' ? t('laboratory.protocols.revokeHint') : undefined,
    color: action === 'revoke' ? 'error' : 'warning',
    inputLabel: t('laboratory.reports.reason'),
    inputRequired: true,
    inputMinLength: 2,
    inputMaxLength: 500,
    confirmLabel: t(`laboratory.reports.${action}`),
  })
  if (r.confirmed) await run(() => api.post<TestProtocolView>(`${url()}/${action}`, { reason: r.value }))
}
async function remove() {
  const r = await confirm({ title: t('laboratory.protocols.removeTitle'), color: 'error', confirmLabel: t('common.remove') })
  if (!r.confirmed) return
  await api.del(url())
  open.value = false
  emit('changed')
}
async function preview() {
  if (canEnter.value && !(await saveThen(putRest))) return
  await api.openBlob(`${url()}/pdf`)
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="protocol?.protocolNumber ? t('laboratory.protocols.number', { number: protocol.protocolNumber }) : t('laboratory.protocols.one')"
    :description="protocol ? `${protocol.sample.barcode} · ${protocol.sample.object.name} · ${protocol.sample.act.organization}` : ''"
    :ui="{ content: 'sm:max-w-4xl' }"
  >
    <template #body>
      <div v-if="!protocol" class="space-y-2"><USkeleton v-for="i in 6" :key="i" class="h-9" /></div>
      <div v-else class="space-y-4">
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <UBadge :color="statusColor[protocol.status]" variant="subtle" :label="t(`laboratory.reports.status.${protocol.status}`)" />
          <span v-if="protocol.submittedAt" class="text-muted">{{ t('laboratory.reports.submittedBy', { name: userName(protocol.submittedBy), at: formatDateTime(protocol.submittedAt) }) }}</span>
          <span v-if="protocol.approvedAt" class="text-muted">· {{ t('laboratory.reports.approvedBy', { name: userName(protocol.approvedBy), at: formatDateTime(protocol.approvedAt) }) }}</span>
        </div>
        <UAlert v-if="protocol.returnReason && protocol.status === 'DRAFT'" color="warning" variant="subtle" icon="i-lucide-undo-2" :title="t('laboratory.reports.returned')" :description="protocol.returnReason" />
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="text-left text-xs text-muted">
              <tr>
                <th class="py-1 pr-2">{{ t('laboratory.reports.test') }}</th>
                <th class="py-1 pr-2">{{ t('laboratory.requirements.requirement') }}</th>
                <th class="py-1 pr-2">{{ t('laboratory.reports.value') }}</th>
                <th class="py-1 pr-2">{{ t('laboratory.reports.unit') }}</th>
                <th class="py-1">{{ t('laboratory.protocols.conformity') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr v-for="v in protocol.values" :key="v.testId">
                <td class="py-1.5 pr-2 font-medium">{{ v.testName }}<span class="font-normal"><ExternalSourceLine :sources="protocol.external" :test-id="v.testId" /></span></td>
                <td class="py-1.5 pr-2 tabular text-muted">{{ requirementText(v) }}</td>
                <td class="py-1.5 pr-2">
                  <template v-if="canEnter">
                    <USelect v-if="v.resultType === 'OPTION'" v-model="values[v.testId]" :items="v.options" :aria-label="v.testName" class="w-40" />
                    <UInput v-else v-model="values[v.testId]" :maxlength="200" :aria-label="v.testName" :placeholder="v.resultType === 'NUMBER' ? '12,5 / <0,01' : ''" class="w-40" />
                  </template>
                  <span v-else class="tabular">{{ v.value ?? '—' }}</span>
                </td>
                <td class="py-1.5 pr-2 text-muted">{{ v.unit ?? '' }}</td>
                <td class="py-1.5" :class="edited(v) ? 'text-muted' : conformity(v).class">{{ edited(v) ? '…' : conformity(v).label }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <LinkedServices :key="`${protocol.id}-${canEnter}`" v-model="services" :known="protocol.services.map((s) => ({ id: s.serviceId, name: s.name, stages: s.stages }))" staged :disabled="!canEnter" />
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField :label="t('laboratory.protocols.testedFrom')" required><UInput v-model="form.testedFrom" type="date" :max="form.testedTo" :disabled="!canEnter" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.protocols.testedTo')" required><UInput v-model="form.testedTo" type="date" :min="form.testedFrom" :disabled="!canEnter" class="w-full" /></UFormField>
          <UFormField v-for="f in (['objectDocument', 'methodDocument', 'conditions', 'marking'] as const)" :key="f" :label="t(`laboratory.protocols.${f}`)"><UInput v-model="form[f]" :maxlength="300" :disabled="!canEnter" class="w-full" /></UFormField>
          <UFormField :label="t('labControl.note')" class="sm:col-span-2"><UTextarea v-model="form.note" :rows="2" :maxlength="2000" :disabled="!canEnter" class="w-full" /></UFormField>
        </div>
      </div>
    </template>
    <template #footer>
      <div v-if="protocol" class="flex w-full flex-wrap justify-between gap-2">
        <div class="flex gap-2">
          <UButton color="neutral" variant="outline" icon="i-lucide-file-text" :disabled="busy" :label="t('laboratory.reports.pdf')" @click="preview" />
          <UButton v-if="canEnter && !protocol.protocolNumber" color="error" variant="ghost" icon="i-lucide-trash-2" :aria-label="t('common.remove')" @click="remove" />
        </div>
        <div class="flex flex-wrap gap-2">
          <template v-if="canEnter">
            <UButton color="neutral" variant="ghost" icon="i-lucide-save" :loading="busy" :label="t('common.save')" @click="save" />
            <UButton icon="i-lucide-send" :loading="busy" :label="t('laboratory.reports.submit')" @click="submit" />
          </template>
          <template v-if="canApprove && protocol.status === 'SUBMITTED'">
            <UButton color="warning" variant="outline" icon="i-lucide-undo-2" :disabled="busy" :label="t('laboratory.reports.return')" @click="withReason('return')" />
            <UTooltip :text="t('laboratory.reports.notYourself')" :disabled="!sameAuthor">
              <UButton color="success" icon="i-lucide-badge-check" :loading="busy" :disabled="sameAuthor" :label="t('laboratory.reports.approve')" @click="approve" />
            </UTooltip>
          </template>
          <UButton v-if="canApprove && protocol.status === 'APPROVED'" color="error" variant="outline" icon="i-lucide-rotate-ccw" :disabled="busy" :label="t('laboratory.reports.revoke')" @click="withReason('revoke')" />
        </div>
      </div>
    </template>
  </UModal>
</template>
