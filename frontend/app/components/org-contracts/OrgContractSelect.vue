<script setup lang="ts">
import type { OrgContractOption, OrgContractRef } from '~/types/api'

/**
 * Organization contract picker (checkout, package-contract payer). Offers active contracts within their period.
 * A contract with a client list admits only listed patients (spec §6.4): for any other patient — or a patient that
 * is being created — a warning is shown and `blocked` is emitted so the caller can stop the submit. While the options
 * load the choice counts as blocked too. `keep` (payment edit): the contract already saved on the record — listed even
 * when it is no longer offered, and keeping it is never blocked (the backend re-checks a contract only when it changes).
 */
const props = defineProps<{
  patientId?: string | null
  /** The patient does not exist yet (checkout "new patient"). */
  newPatient?: boolean
  clearable?: boolean
  /** Preselect when the patient is on exactly one listed contract. */
  autoSelect?: boolean
  /** Message shown when the chosen contract is unusable (default: generic). */
  blockedMessage?: string
  keep?: OrgContractRef | null
}>()
const model = defineModel<string | undefined>()
/** True while the options load (parents disable their submit meanwhile). */
const loadingModel = defineModel<boolean>('loading', { default: false })
const emit = defineEmits<{ blocked: [boolean] }>()
const { t } = useI18n()
const api = useApi()
const { format } = useMoney()

const options = ref<OrgContractOption[]>([])
const loading = ref(false)
let requestSeq = 0

async function load(patientChanged: boolean) {
  const seq = ++requestSeq
  loading.value = true
  try {
    const rows = await api.get<OrgContractOption[]>('/organization-contracts/options', { patientId: props.patientId ?? undefined })
    if (seq !== requestSeq) return // a newer patient was chosen meanwhile
    options.value = rows
    if (patientChanged && model.value && model.value !== props.keep?.id) {
      // the new patient is not on the previously chosen contract's list → drop it
      const chosen = rows.find((o) => o.id === model.value)
      if (chosen?.clientsCount && !chosen.isMember) model.value = undefined
    }
    if (props.autoSelect && !model.value) {
      const mine = rows.filter((o) => o.clientsCount > 0 && o.isMember)
      if (mine.length === 1) model.value = mine[0]!.id
    }
  } catch {
    if (seq === requestSeq) options.value = []
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}
watch(
  () => props.patientId,
  (now, before) => void load(before !== undefined && now !== before),
  { immediate: true },
)

const labelOf = (o: OrgContractRef) => (o.organization ? `${o.contractNumber} · ${o.organization}` : o.contractNumber)
const items = computed(() => {
  const rows = options.value.map((o) => ({
    value: o.id,
    label: labelOf(o),
    description: o.clientsCount ? t('orgContracts.select.listed', { n: o.clientsCount }) : t('orgContracts.select.open'),
    icon: o.clientsCount && o.isMember ? 'i-lucide-user-check' : 'i-lucide-building-2',
  }))
  const keep = props.keep
  if (keep && !options.value.some((o) => o.id === keep.id)) rows.unshift({ value: keep.id, label: labelOf(keep), description: '', icon: 'i-lucide-file-signature' })
  return rows
})
const selected = computed(() => options.value.find((o) => o.id === model.value))

const problem = computed<string | null>(() => {
  if (!model.value || loading.value || model.value === props.keep?.id) return null
  const o = selected.value
  if (!o) return props.blockedMessage ?? t('orgContracts.select.unavailable')
  if (!o.clientsCount) return null
  if (props.newPatient) return t('orgContracts.select.newPatientListed')
  if (!props.patientId) return null
  if (!o.isMember) return t('orgContracts.select.notMember', { org: o.organization ?? o.contractNumber })
  return null
})
watch(loading, (v) => (loadingModel.value = v), { immediate: true })
const blocked = computed(() => Boolean(model.value) && (loading.value || Boolean(problem.value)))
watch(blocked, (b) => emit('blocked', b), { immediate: true })

const alertActions = computed(() =>
  props.clearable ? [{ label: t('orgContracts.select.clear'), icon: 'i-lucide-x', color: 'neutral' as const, variant: 'outline' as const, onClick: () => (model.value = undefined) }] : [],
)
</script>

<template>
  <div class="space-y-2">
    <USelectMenu
      v-model="model"
      :items="items"
      value-key="value"
      :loading="loading"
      :clear="props.clearable"
      icon="i-lucide-building-2"
      :placeholder="t('orgContracts.select.placeholder')"
      :search-input="{ placeholder: t('common.search') }"
      class="w-full"
    >
      <template #empty>{{ t('orgContracts.select.none') }}</template>
    </USelectMenu>
    <UAlert v-if="problem" color="error" variant="subtle" icon="i-lucide-user-x" :title="problem" :actions="alertActions" />
    <UAlert
      v-if="!problem && selected?.balance && selected.balance.level > 0"
      :color="selected.balance.level === 2 ? 'error' : 'warning'"
      variant="subtle"
      icon="i-lucide-banknote"
      :title="selected.balance.level === 2 ? t('orgContracts.balance.exhausted') : t('orgContracts.balance.low', { n: selected.balance.usedPercent })"
      :description="t('orgContracts.balance.remaining', { sum: format(selected.balance.remaining) })"
    />
    <p v-if="!problem && selected?.clientsCount && selected.isMember" class="flex items-center gap-1 text-xs text-success">
      <UIcon name="i-lucide-user-check" class="size-4" />
      {{ t('orgContracts.select.member') }}
    </p>
  </div>
</template>
