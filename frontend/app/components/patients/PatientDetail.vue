<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { Patient, PatientContract, PatientContractListItem, PatientHistory, Payment, QueueTicket, Visit } from '~/types/api'
import { ApiError } from '~/utils/api-error'

const props = defineProps<{ id: string; backTo: string; readonly?: boolean }>()
const { t } = useI18n()
const auth = useAuthStore()
const api = useApi()
const branches = useBranchStore()
const geo = useGeoStore()
onMounted(() => void geo.load().catch(() => undefined))
const labels = useLabels()
const { formatDate, formatDateTime, age } = useDate()
const toast = useToast()
const { confirm } = useConfirm()

const patient = ref<Patient | null>(null)
const history = ref<PatientHistory | null>(null)
const loading = ref(true)
const error = ref<ApiError | null>(null)
const editOpen = ref(false)
const selectedPayment = ref<string | null>(null)
/** Payment data (history, contracts) needs PAYMENTS_VIEW; the API leaves it out otherwise. */
const showPayments = computed(() => auth.can('PAYMENTS_VIEW'))
const tab = ref(showPayments.value ? 'payments' : 'tickets')
const contracts = ref<PatientContractListItem[]>([])
const contractFormOpen = ref(false)
const contractsBase = '/admin/contracts'
const showContracts = computed(() => !props.readonly && showPayments.value)
/** Doctors read results (the laborant uploads from the cabinet); staff need a LAB_RESULTS_* code. */
const showResults = computed(() => auth.hasRole('DOCTOR') || auth.can('LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE'))
const resultsCount = ref<number | undefined>(undefined)

async function load() {
  loading.value = true
  error.value = null
  try {
    const [p, h] = await Promise.all([api.get<Patient>(`/patients/${props.id}`), api.get<PatientHistory>(`/patients/${props.id}/history`)])
    patient.value = p
    history.value = h
  } catch (e) {
    error.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
    loading.value = false
    return
  }
  loading.value = false
  // Secondary call: needs PAYMENTS_VIEW and must never fail the page
  if (showContracts.value) {
    try {
      contracts.value = (await api.list<PatientContractListItem>('/patient-contracts', { patientId: props.id, limit: 50 }, { toastError: false })).data
    } catch {
      contracts.value = []
    }
  }
}
onMounted(load)

const tabs = computed(() => [
  ...(!showPayments.value ? [] : [{ label: t('patients.payments'), value: 'payments', icon: 'i-lucide-wallet', badge: history.value?.payments.length }]),
  { label: t('patients.tickets'), value: 'tickets', icon: 'i-lucide-list-ordered', badge: history.value?.tickets.length },
  { label: t('patients.visits'), value: 'visits', icon: 'i-lucide-stethoscope', badge: history.value?.visits.length },
  ...(!showContracts.value ? [] : [{ label: t('contracts.title'), value: 'contracts', icon: 'i-lucide-file-signature', badge: contracts.value.length }]),
  ...(!showResults.value ? [] : [{ label: t('labResults.title'), value: 'results', icon: 'i-lucide-flask-conical', badge: resultsCount.value }]),
])

const paymentColumns = computed<TableColumn<Payment>[]>(() => [
  { accessorKey: 'receiptNumber', header: t('payments.receipt') },
  { accessorKey: 'createdAt', header: t('common.date') },
  { id: 'services', header: t('payments.services') },
  { accessorKey: 'totalAmount', header: t('common.total') },
  { accessorKey: 'method', header: t('payments.method') },
  { accessorKey: 'status', header: t('common.status') },
])
const ticketColumns = computed<TableColumn<QueueTicket>[]>(() => [
  { accessorKey: 'ticketNumber', header: t('queues.ticket') },
  { accessorKey: 'queueDate', header: t('common.date') },
  { id: 'doctor', header: t('queues.doctor') },
  { id: 'services', header: t('payments.services') },
  { accessorKey: 'status', header: t('common.status') },
])
const visitColumns = computed<TableColumn<Visit>[]>(() => [
  { accessorKey: 'startedAt', header: t('visits.startedAt') },
  { accessorKey: 'endedAt', header: t('visits.endedAt') },
  { accessorKey: 'complaint', header: t('visits.complaint') },
  { accessorKey: 'diagnosis', header: t('visits.diagnosis') },
  { accessorKey: 'notes', header: t('visits.notes') },
])

const contractColumns = computed<TableColumn<PatientContractListItem>[]>(() => [
  { accessorKey: 'contractNumber', header: t('contracts.number') },
  { accessorKey: 'createdAt', header: t('common.date') },
  { id: 'units', header: t('contracts.used') },
  { accessorKey: 'totalAmount', header: t('common.total') },
  { accessorKey: 'paymentStatus', header: t('contracts.paymentStatus') },
  { accessorKey: 'status', header: t('common.status') },
])

/** Only a patient without history can be deleted (409 PATIENT_HAS_HISTORY is shown as a toast). */
async function remove() {
  const p = patient.value
  if (!p) return
  const r = await confirm({
    title: t('patients.delete'),
    description: t('patients.deleteConfirm', { name: personName(p, true) }),
    confirmLabel: t('patients.delete'),
    color: 'error',
    icon: 'i-lucide-trash-2',
  })
  if (!r.confirmed) return
  await api.del(`/patients/${p.id}`)
  toast.add({ title: t('patients.deleted'), color: 'success', icon: 'i-lucide-check' })
  await navigateTo(props.backTo)
}

function onContractCreated(c: PatientContract) {
  void navigateTo(`${contractsBase}/${c.id}`)
}
</script>

<template>
  <div>
    <UButton :to="props.backTo" color="neutral" variant="ghost" icon="i-lucide-arrow-left" :label="t('common.back')" class="-ml-2 mb-4" />
    <ErrorState v-if="error" :error="error" @retry="load" />
    <div v-else class="grid gap-6 xl:grid-cols-[340px_1fr]">
      <UCard>
        <div v-if="loading" class="space-y-3">
          <USkeleton class="mx-auto size-20 rounded-full" />
          <USkeleton v-for="i in 6" :key="i" class="h-6" />
        </div>
        <div v-else-if="patient">
          <div class="flex flex-col items-center text-center">
            <UAvatar :src="patient.avatar ?? undefined" :alt="personName(patient)" size="3xl" class="size-20" />
            <p class="mt-3 text-lg font-semibold text-highlighted">{{ personName(patient, true) }}</p>
            <UBadge color="primary" variant="soft" class="mt-1 font-mono">{{ patient.patientCode }}</UBadge>
          </div>
          <div class="mt-5 divide-y divide-default">
            <InfoRow :label="t('person.phone')" :value="patient.phone" icon="i-lucide-phone" />
            <InfoRow :label="t('person.birthDate')" icon="i-lucide-cake">
              {{ formatDate(patient.birthDate) }}
              <span v-if="age(patient.birthDate) !== null" class="text-muted">({{ t('patients.years', { n: age(patient.birthDate) }) }})</span>
            </InfoRow>
            <InfoRow :label="t('person.gender')" :value="labels.gender(patient.gender)" icon="i-lucide-venus-and-mars" />
            <InfoRow :label="t('person.passport')" :value="patient.passport" icon="i-lucide-id-card" />
            <InfoRow :label="t('person.email')" :value="patient.email" icon="i-lucide-mail" />
            <InfoRow :label="t('person.profession')" :value="patient.profession" icon="i-lucide-briefcase" />
            <InfoRow :label="t('person.address')" :value="geo.fullAddress(patient)" icon="i-lucide-map-pin" />
            <InfoRow v-if="branches.isAll" :label="t('branches.branch')" :value="branches.nameOf(patient.branchId)" icon="i-lucide-hospital" />
            <InfoRow :label="t('common.createdAt')" :value="formatDateTime(patient.createdAt)" icon="i-lucide-calendar" />
          </div>
          <div class="mt-4 rounded-lg border border-default p-3">
            <p class="mb-2 flex items-center gap-2 text-sm font-medium text-highlighted">
              <UIcon name="i-lucide-building-2" class="size-4 text-muted" />{{ t('nav.orgContracts') }}
            </p>
            <ul v-if="patient.orgContracts?.length" class="space-y-1.5 text-sm">
              <li v-for="c in patient.orgContracts" :key="c.id" class="flex items-center justify-between gap-2">
                <NuxtLink v-if="!props.readonly && auth.can('CONTRACTS_VIEW')" :to="`/admin/org-contracts/${c.id}`" class="min-w-0 truncate hover:text-primary">
                  {{ c.organization ?? c.contractNumber }}
                </NuxtLink>
                <span v-else class="min-w-0 truncate">{{ c.organization ?? c.contractNumber }}</span>
                <UBadge size="sm" color="info" variant="soft" icon="i-lucide-building-2" class="shrink-0 font-mono">{{ c.contractNumber }}</UBadge>
              </li>
            </ul>
            <p v-else class="text-sm text-muted">{{ t('orgContracts.noMemberships') }}</p>
          </div>
          <div v-if="!props.readonly && (auth.can('PATIENTS_NAME_EDIT') || auth.can('PAYMENTS_CREATE'))" class="mt-5 grid grid-cols-2 gap-2">
            <UButton v-if="auth.can('PATIENTS_NAME_EDIT')" color="neutral" variant="outline" icon="i-lucide-pencil" :label="t('common.edit')" block @click="editOpen = true" />
            <UButton v-if="auth.can('PAYMENTS_CREATE')" :to="{ path: '/registrar/checkout', query: { patient: patient.id } }" icon="i-lucide-clipboard-plus" :label="t('patients.newVisit')" block />
          </div>
          <UButton
            v-if="!props.readonly && auth.can('PATIENTS_DELETE')"
            color="error"
            variant="soft"
            icon="i-lucide-trash-2"
            :label="t('patients.delete')"
            block
            class="mt-2"
            @click="remove"
          />
        </div>
      </UCard>

      <div class="min-w-0">
        <UTabs v-model="tab" :items="tabs" variant="link" :content="false" class="mb-4" />
        <div v-if="loading" class="space-y-2">
          <USkeleton v-for="i in 5" :key="i" class="h-12" />
        </div>
        <template v-else-if="history">
          <DataTable v-if="tab === 'payments'" :data="history.payments" :columns="paymentColumns" :paginate="false" :row-clickable="showContracts" @row-click="(p) => (selectedPayment = p.id)">
            <template #receiptNumber-cell="{ row }">
              <span class="font-mono text-xs">{{ row.original.receiptNumber }}</span>
            </template>
            <template #createdAt-cell="{ row }">{{ formatDateTime(row.original.createdAt) }}</template>
            <template #services-cell="{ row }">
              <span class="line-clamp-2 max-w-72">{{ row.original.items.map((i) => i.serviceName).join(', ') }}</span>
            </template>
            <template #totalAmount-cell="{ row }"><MoneyText :value="row.original.totalAmount" /></template>
            <template #method-cell="{ row }">{{ labels.paymentMethod(row.original.method) }}</template>
            <template #status-cell="{ row }"><StatusBadge kind="payment" :value="row.original.status" /></template>
          </DataTable>
          <DataTable v-else-if="tab === 'tickets'" :data="history.tickets" :columns="ticketColumns" :paginate="false">
            <template #ticketNumber-cell="{ row }">
              <span class="font-mono text-base font-bold text-highlighted">{{ row.original.ticketNumber }}</span>
            </template>
            <template #queueDate-cell="{ row }">{{ formatDate(row.original.queueDate) }}</template>
            <template #doctor-cell="{ row }">
              {{ doctorName(row.original.doctor) }}
              <span v-if="row.original.roomNumber" class="text-muted">· {{ t('queues.roomShort', { room: row.original.roomNumber }) }}</span>
            </template>
            <template #services-cell="{ row }">{{ row.original.services.map((s) => s.name).join(', ') }}</template>
            <template #status-cell="{ row }"><StatusBadge kind="queue" :value="row.original.status" /></template>
          </DataTable>
          <DataTable v-else-if="tab === 'visits'" :data="history.visits" :columns="visitColumns" :paginate="false">
            <template #startedAt-cell="{ row }">{{ formatDateTime(row.original.startedAt) }}</template>
            <template #endedAt-cell="{ row }">{{ formatDateTime(row.original.endedAt) }}</template>
            <template #complaint-cell="{ row }"><span class="line-clamp-2">{{ row.original.complaint ?? '—' }}</span></template>
            <template #diagnosis-cell="{ row }"><span class="line-clamp-2">{{ row.original.diagnosis ?? '—' }}</span></template>
            <template #notes-cell="{ row }"><span class="line-clamp-2">{{ row.original.notes ?? '—' }}</span></template>
          </DataTable>
          <PatientLabResults
            v-else-if="tab === 'results' && patient"
            :patient-id="patient.id"
            :patient-name="personName(patient, true)"
            :phone="patient.phone"
            @count="(n) => (resultsCount = n)"
          />
          <div v-else-if="tab === 'contracts'" class="space-y-3">
            <div class="flex justify-end">
              <UButton v-if="auth.can('PAYMENTS_CREATE')" icon="i-lucide-file-plus" :label="t('contracts.create')" @click="contractFormOpen = true" />
            </div>
            <DataTable
              :data="contracts"
              :columns="contractColumns"
              :paginate="false"
              row-clickable
              :empty-title="t('contracts.empty')"
              empty-icon="i-lucide-file-signature"
              @row-click="(c) => navigateTo(`${contractsBase}/${c.id}`)"
            >
              <template #contractNumber-cell="{ row }"><span class="font-mono text-xs font-semibold">{{ row.original.contractNumber }}</span></template>
              <template #createdAt-cell="{ row }">{{ formatDate(row.original.createdAt) }}</template>
              <template #units-cell="{ row }">{{ row.original.usedUnits }}/{{ row.original.totalUnits }}</template>
              <template #totalAmount-cell="{ row }"><MoneyText :value="row.original.totalAmount" /></template>
              <template #paymentStatus-cell="{ row }"><StatusBadge kind="contractPayment" :value="row.original.paymentStatus" /></template>
              <template #status-cell="{ row }"><StatusBadge kind="contract" :value="row.original.status" /></template>
            </DataTable>
          </div>
        </template>
      </div>
    </div>
    <PatientFormSlideover v-if="!props.readonly" v-model:open="editOpen" :patient="patient" @saved="(p) => (patient = { ...p, orgContracts: patient?.orgContracts })" />
    <PaymentDetailSlideover v-if="showContracts" :payment-id="selectedPayment" @close="selectedPayment = null" @changed="load" />
    <ContractFormModal v-if="!props.readonly" v-model:open="contractFormOpen" :patient="patient" @saved="onContractCreated" />
  </div>
</template>
