<script setup lang="ts">
import type { HygieneGroupView, HygieneParticipant, HygieneParticipantInput, HygieneProgram } from '~/types/hygiene'
import type { ActOrganization } from '~/types/lab'

/** One training group: details, participants with test results, approval by a second person, certificates. */
const props = defineProps<{ groupId: string | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDate, formatDateTime, isoDate } = useDate()

const MAX = 200
type Row = HygieneParticipantInput & Partial<HygieneParticipant> & { key: number }
let nextKey = 0
const group = ref<HygieneGroupView | null>(null)
const loading = ref(false)
const busy = ref(false)
const programs = ref<HygieneProgram[]>([])
const organizations = ref<ActOrganization[]>([])
const form = reactive({ programId: undefined as string | undefined, contractId: undefined as string | undefined, organization: '', trainerName: '', startsOn: '', endsOn: '', note: '' })
const rows = ref<Row[]>([])
const pasted = ref('')
/** Questions in the test: the same for the whole group, so it is typed once. */
const total = ref<number | null>(null)

function show(g: HygieneGroupView) {
  group.value = g
  Object.assign(form, { programId: g.programId, contractId: g.contractId ?? undefined, organization: g.organization ?? '', trainerName: g.trainerName, startsOn: g.startsOn, endsOn: g.endsOn, note: g.note ?? '' })
  rows.value = g.participants.map((p) => ({ ...p, key: nextKey++ }))
  total.value = g.participants.find((p) => p.total)?.total ?? null
}
watch(open, async (o) => {
  if (!o) return
  group.value = null
  rows.value = []
  pasted.value = ''
  total.value = null
  Object.assign(form, { programId: undefined, contractId: undefined, organization: '', trainerName: auth.user ? `${auth.user.lastName} ${auth.user.firstName}`.trim() : '', startsOn: isoDate(), endsOn: isoDate(), note: '' })
  loading.value = true
  try {
    const [p, o] = await Promise.all([
      api.get<HygieneProgram[]>('/hygiene-training/programs'),
      api.get<ActOrganization[]>('/hygiene-training/organizations'),
      props.groupId ? api.get<HygieneGroupView>(`/hygiene-training/groups/${props.groupId}`).then(show) : null,
    ])
    programs.value = p
    organizations.value = o
  } finally {
    loading.value = false
  }
})
function pickContract(id: string | null | undefined) {
  form.contractId = id ?? undefined
  const found = organizations.value.find((x) => x.contractId === id)
  if (found) form.organization = found.organization
}
const programItems = computed(() => programs.value.filter((p) => p.isActive).map((p) => ({ value: p.id, label: p.name })))
const contractItems = computed(() => organizations.value.map((x) => ({ value: x.contractId, label: `${x.organization} (№ ${x.contractNumber})` })))

const editable = computed(() => auth.can('HYGIENE_TRAINING_MANAGE') && (!group.value || group.value.status === 'DRAFT'))
const canApprove = computed(() => auth.can('HYGIENE_TRAINING_APPROVE'))
const sameAuthor = computed(() => !auth.isSuperAdmin && group.value?.submittedBy?.id === auth.user?.id)
const passPercent = computed(() => (group.value ? group.value.passPercent : (programs.value.find((p) => p.id === form.programId)?.passPercent ?? null)))
const hasCertificates = computed(() => group.value?.participants.some((p) => p.certificateNumber && !p.revokedAt))
const statusColor = { DRAFT: 'neutral', SUBMITTED: 'warning', APPROVED: 'success' } as const
const userName = (u: { firstName: string; lastName: string } | null) => (u ? `${u.lastName} ${u.firstName}` : '—')

/** The same rule as the server, to show the outcome while typing. */
const outcome = (r: Row): boolean | null => {
  if (!r.attended) return false
  if (passPercent.value === null) return r.passed
  return r.correct === null || !total.value ? null : r.correct * 100 >= passPercent.value * total.value
}
const outcomeLabel = (r: Row) => {
  if (!r.attended) return { label: t('hygiene.groups.absent'), color: 'neutral' as const }
  const o = editable.value ? outcome(r) : r.passed
  if (o === null) return { label: '—', color: 'neutral' as const }
  return o ? { label: t('hygiene.groups.passed'), color: 'success' as const } : { label: t('hygiene.groups.failed'), color: 'error' as const }
}
const number = (v: string | number) => (String(v).trim() === '' ? null : Math.trunc(Number(v)))
const wrongScore = computed(() => rows.value.some((r) => r.attended && r.correct !== null && (!total.value || r.correct < 0 || r.correct > total.value)))
const missing = computed(() => !form.programId || form.trainerName.trim().length < 2 || !form.startsOn || !form.endsOn || form.endsOn < form.startsOn || rows.value.some((r) => r.fullName.trim().length < 2))

function addPasted() {
  const people = parseParticipantList(pasted.value).slice(0, MAX - rows.value.length)
  rows.value.push(...people.map((p) => ({ ...p, key: nextKey++ })))
  pasted.value = ''
}

async function run(action: () => Promise<HygieneGroupView>, message?: string) {
  busy.value = true
  try {
    show(await action())
    if (message) toast.add({ title: message, color: 'success', icon: 'i-lucide-check' })
    emit('changed')
  } finally {
    busy.value = false
  }
}
const url = () => `/hygiene-training/groups/${group.value!.id}`
function put(): Promise<HygieneGroupView> {
  const { programId, ...header } = form
  const body = {
    ...header,
    contractId: form.contractId ?? null,
    participants: rows.value.map(({ fullName, birthDate, job, attended, correct, passed }) => ({
      fullName,
      birthDate: birthDate || null,
      job,
      attended,
      correct: attended ? correct : null,
      total: attended && correct !== null ? total.value : null,
      passed,
    })),
  }
  return group.value ? api.put<HygieneGroupView>(url(), body) : api.post<HygieneGroupView>('/hygiene-training/groups', { ...body, programId })
}
function checked(): boolean {
  if (!missing.value && !wrongScore.value) return true
  toast.add({ title: t(missing.value ? 'laboratory.acts.fillIn' : 'hygiene.groups.scoreWrong'), color: 'warning' })
  return false
}
const save = () => checked() && run(put, t('labControl.saved'))
const submit = () =>
  checked() &&
  run(async () => {
    show(await put())
    return api.post<HygieneGroupView>(`${url()}/submit`)
  }, t('laboratory.reports.submitted'))
const approve = () => run(() => api.post<HygieneGroupView>(`${url()}/approve`), t('hygiene.groups.approved'))
async function sendBack() {
  const r = await confirm({ title: t('hygiene.groups.returnTitle'), color: 'warning', inputLabel: t('laboratory.reports.reason'), inputRequired: true, inputMinLength: 2, inputMaxLength: 500, confirmLabel: t('laboratory.reports.return') })
  if (r.confirmed) await run(() => api.post<HygieneGroupView>(`${url()}/return`, { reason: r.value }))
}
async function remove() {
  const r = await confirm({ title: t('hygiene.groups.removeTitle'), color: 'error', confirmLabel: t('common.remove') })
  if (!r.confirmed) return
  await api.del(url())
  open.value = false
  emit('changed')
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="group ? t('hygiene.groups.number', { number: group.groupNumber }) : t('hygiene.groups.create')"
    :description="group?.programName ?? t('hygiene.groups.createHint')"
    :ui="{ content: 'sm:max-w-5xl' }"
  >
    <template #body>
      <div v-if="loading" class="space-y-2"><USkeleton v-for="i in 6" :key="i" class="h-9" /></div>
      <EmptyState v-else-if="!groupId && !group && !programItems.length" icon="i-lucide-book-open" :title="t('hygiene.programs.empty')" :description="t('hygiene.groups.noPrograms')" compact />
      <div v-else class="space-y-4">
        <div v-if="group" class="flex flex-wrap items-center gap-2 text-sm">
          <UBadge :color="statusColor[group.status]" variant="subtle" :label="t(`laboratory.reports.status.${group.status}`)" />
          <span v-if="group.submittedAt" class="text-muted">{{ t('laboratory.reports.submittedBy', { name: userName(group.submittedBy), at: formatDateTime(group.submittedAt) }) }}</span>
          <span v-if="group.approvedAt" class="text-muted">· {{ t('laboratory.reports.approvedBy', { name: userName(group.approvedBy), at: formatDateTime(group.approvedAt) }) }}</span>
        </div>
        <UAlert v-if="group?.returnReason && group.status === 'DRAFT'" color="warning" variant="subtle" icon="i-lucide-undo-2" :title="t('laboratory.reports.returned')" :description="group.returnReason" />
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField v-if="!group" :label="t('hygiene.programs.one')" required><USelect v-model="form.programId" :items="programItems" class="w-full" /></UFormField>
          <UFormField v-if="editable && contractItems.length" :label="t('laboratory.acts.contract')">
            <USelectMenu :model-value="form.contractId" :items="contractItems" value-key="value" clear class="w-full" @update:model-value="pickContract" />
          </UFormField>
          <UFormField :label="t('laboratory.acts.organization')" :hint="editable ? t('hygiene.groups.organizationHint') : undefined"><UInput v-model="form.organization" :maxlength="255" :disabled="!editable" class="w-full" /></UFormField>
          <UFormField :label="t('hygiene.groups.trainer')" required><UInput v-model="form.trainerName" :maxlength="150" :disabled="!editable" class="w-full" /></UFormField>
          <UFormField :label="t('hygiene.groups.startsOn')" required><UInput v-model="form.startsOn" type="date" :disabled="!editable" class="w-full" /></UFormField>
          <UFormField :label="t('hygiene.groups.endsOn')" required><UInput v-model="form.endsOn" type="date" :min="form.startsOn" :disabled="!editable" class="w-full" /></UFormField>
          <UFormField :label="t('labControl.note')" class="sm:col-span-2"><UInput v-model="form.note" :maxlength="1000" :disabled="!editable" class="w-full" /></UFormField>
        </div>

        <div class="flex flex-wrap items-end justify-between gap-3">
          <p class="font-medium">{{ t('hygiene.groups.participants', { n: rows.length }) }}</p>
          <div class="flex items-center gap-3 text-sm">
            <span class="text-muted">{{ passPercent ? t('hygiene.programs.passValue', { n: passPercent }) : t('hygiene.programs.trainerDecides') }}</span>
            <label class="flex items-center gap-2">
              {{ t('hygiene.groups.questions') }}
              <UInput :model-value="String(total ?? '')" type="number" min="1" max="1000" :disabled="!editable" class="w-20" @update:model-value="(v) => (total = number(v))" />
            </label>
          </div>
        </div>
        <div v-if="rows.length" class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="text-left text-xs text-muted">
              <tr>
                <th class="py-1 pr-2">№</th>
                <th class="py-1 pr-2">{{ t('hygiene.groups.fullName') }}</th>
                <th class="py-1 pr-2">{{ t('hygiene.groups.birthDate') }}</th>
                <th class="py-1 pr-2">{{ t('hygiene.groups.job') }}</th>
                <th class="py-1 pr-2">{{ t('hygiene.groups.attended') }}</th>
                <th class="py-1 pr-2">{{ t('hygiene.groups.correct') }}</th>
                <th class="py-1 pr-2">{{ t('hygiene.groups.outcome') }}</th>
                <th />
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr v-for="(r, i) in rows" :key="r.key">
                <td class="py-1.5 pr-2 text-muted">{{ i + 1 }}</td>
                <template v-if="editable">
                  <td class="py-1.5 pr-2"><UInput v-model="r.fullName" :maxlength="200" :aria-label="t('hygiene.groups.fullName')" class="w-56" /></td>
                  <td class="py-1.5 pr-2"><UInput :model-value="r.birthDate ?? ''" type="date" :max="isoDate()" :aria-label="t('hygiene.groups.birthDate')" class="w-36" @update:model-value="(v) => (r.birthDate = v || null)" /></td>
                  <td class="py-1.5 pr-2"><UInput :model-value="r.job ?? ''" :maxlength="150" :aria-label="t('hygiene.groups.job')" class="w-36" @update:model-value="(v) => (r.job = v || null)" /></td>
                  <td class="py-1.5 pr-2"><UCheckbox v-model="r.attended" :aria-label="`${r.fullName}: ${t('hygiene.groups.attended')}`" /></td>
                  <td class="py-1.5 pr-2"><UInput :model-value="String(r.correct ?? '')" type="number" min="0" :max="total ?? undefined" :disabled="!r.attended" :aria-label="`${r.fullName}: ${t('hygiene.groups.correct')}`" class="w-20" @update:model-value="(v) => (r.correct = number(v))" /></td>
                </template>
                <template v-else>
                  <td class="py-1.5 pr-2 font-medium">{{ r.fullName }}</td>
                  <td class="py-1.5 pr-2">{{ r.birthDate ? formatDate(r.birthDate) : '' }}</td>
                  <td class="py-1.5 pr-2">{{ r.job ?? '' }}</td>
                  <td class="py-1.5 pr-2"><UIcon :name="r.attended ? 'i-lucide-check' : 'i-lucide-minus'" class="size-4" :aria-label="r.attended ? t('hygiene.groups.attended') : t('hygiene.groups.absent')" /></td>
                  <td class="py-1.5 pr-2 tabular">{{ r.correct === null ? '' : `${r.correct} / ${r.total}` }}</td>
                </template>
                <td class="py-1.5 pr-2">
                  <div v-if="editable && passPercent === null && r.attended" class="flex gap-1">
                    <UButton size="xs" :color="r.passed === true ? 'success' : 'neutral'" :variant="r.passed === true ? 'solid' : 'outline'" :aria-pressed="r.passed === true" :label="t('hygiene.groups.passed')" @click="r.passed = true" />
                    <UButton size="xs" :color="r.passed === false ? 'error' : 'neutral'" :variant="r.passed === false ? 'solid' : 'outline'" :aria-pressed="r.passed === false" :label="t('hygiene.groups.failed')" @click="r.passed = false" />
                  </div>
                  <UBadge v-else :color="outcomeLabel(r).color" variant="subtle" :label="outcomeLabel(r).label" />
                </td>
                <td class="py-1.5 text-right">
                  <UButton v-if="editable" size="xs" color="error" variant="ghost" icon="i-lucide-x" :aria-label="t('common.remove')" @click="rows.splice(i, 1)" />
                  <template v-else-if="r.certificateNumber">
                    <span v-if="r.revokedAt" class="text-xs text-error">{{ r.certificateNumber }} · {{ t('hygiene.certificates.state.REVOKED') }}</span>
                    <UButton v-else size="xs" color="neutral" variant="ghost" icon="i-lucide-printer" :label="r.certificateNumber" @click="api.openBlob(`${url()}/certificates/${r.id}`)" />
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="editable && rows.length < MAX" class="space-y-2">
          <UButton size="sm" variant="soft" icon="i-lucide-plus" :label="t('hygiene.groups.addPerson')" @click="rows.push({ ...emptyParticipant(), key: nextKey++ })" />
          <UFormField :label="t('hygiene.groups.paste')" :help="t('hygiene.groups.pasteHint')"><UTextarea v-model="pasted" :rows="2" class="w-full" /></UFormField>
          <UButton v-if="pasted.trim()" size="sm" icon="i-lucide-list-plus" :label="t('hygiene.groups.pasteAdd')" @click="addPasted" />
        </div>
      </div>
    </template>
    <template #footer>
      <div v-if="!loading" class="flex w-full flex-wrap justify-between gap-2">
        <div>
          <UButton v-if="group && editable" color="error" variant="ghost" icon="i-lucide-trash-2" :aria-label="t('common.remove')" @click="remove" />
          <UButton v-if="hasCertificates" color="neutral" variant="outline" icon="i-lucide-printer" :label="t('hygiene.groups.printAll')" @click="api.openBlob(`${url()}/certificates`)" />
        </div>
        <div class="flex flex-wrap gap-2">
          <template v-if="editable">
            <UButton color="neutral" variant="ghost" icon="i-lucide-save" :loading="busy" :label="t('common.save')" @click="save" />
            <UButton icon="i-lucide-send" :loading="busy" :label="t('laboratory.reports.submit')" @click="submit" />
          </template>
          <template v-if="canApprove && group?.status === 'SUBMITTED'">
            <UButton color="warning" variant="outline" icon="i-lucide-undo-2" :disabled="busy" :label="t('laboratory.reports.return')" @click="sendBack" />
            <UTooltip :text="t('laboratory.reports.notYourself')" :disabled="!sameAuthor">
              <UButton color="success" icon="i-lucide-badge-check" :loading="busy" :disabled="sameAuthor" :label="t('hygiene.groups.approve')" @click="approve" />
            </UTooltip>
          </template>
        </div>
      </div>
    </template>
  </UModal>
</template>
