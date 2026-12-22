<script setup lang="ts">
import type { Doctor, KioskCatalog, Patient, PatientContract } from '~/types/api'
import { NO_DOCTOR } from '~/utils/constants'
import type { ContractLine } from './ContractItemsEditor.vue'

type PatientRef = Pick<Patient, 'id' | 'patientCode' | 'firstName' | 'lastName' | 'middleName' | 'phone'>

/** Create a DRAFT (pick patient, diagnosis, services cart, terms) or edit an existing DRAFT. */
const props = defineProps<{ contract?: PatientContract | null; patient?: PatientRef | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [PatientContract] }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { formatDate, isoDate } = useDate()

const catalog = ref<KioskCatalog>({ departments: [] })
const doctors = ref<Doctor[]>([])
const lookupsLoading = ref(false)
const saving = ref(false)
const selectedPatient = ref<PatientRef | null>(null)
const patientSearch = ref('')
const searchResults = ref<Patient[]>([])
const searching = ref(false)
const patientFormOpen = ref(false)
const lines = ref<ContractLine[]>([])
const form = reactive({ diagnosis: '', paymentTerms: '', allowCredit: false, validUntil: '', payerContractId: undefined as string | undefined })
/** The patient is not on the chosen payer contract's client list (spec §6.7). */
const payerBlocked = ref(false)
/** The payer options are still loading: saving waits (the button is disabled). */
const payerLoading = ref(false)
const isEdit = computed(() => !!props.contract)

async function loadLookups() {
  if (catalog.value.departments.length) return
  lookupsLoading.value = true
  try {
    const [cat, docs] = await Promise.all([api.get<KioskCatalog>('/kiosk/catalog'), api.get<Doctor[]>('/doctors', { limit: 100 })])
    catalog.value = cat
    doctors.value = docs
  } finally {
    lookupsLoading.value = false
  }
}

function reset() {
  const c = props.contract
  selectedPatient.value = c?.patient ?? props.patient ?? null
  patientSearch.value = ''
  searchResults.value = []
  Object.assign(form, {
    diagnosis: c?.diagnosis ?? '',
    paymentTerms: c?.paymentTerms ?? '',
    allowCredit: c?.allowCredit ?? false,
    validUntil: c?.validUntil ?? '',
    payerContractId: c?.payerContract?.id ?? undefined,
  })
  lines.value = (c?.items ?? []).map((i) => ({
    serviceId: i.serviceId,
    serviceName: i.serviceName,
    catalogPrice: i.catalogPrice,
    doctorId: i.doctor?.id ?? NO_DOCTOR,
    quantity: i.quantity,
    price: i.price,
  }))
}

watch(open, (isOpen) => {
  if (!isOpen) return
  reset()
  void loadLookups()
})

const runSearch = useDebounceFn(async () => {
  const q = patientSearch.value.trim()
  if (q.length < 2) {
    searchResults.value = []
    return
  }
  searching.value = true
  try {
    searchResults.value = (await api.list<Patient>('/patients', { search: q, limit: 8 })).data
  } catch {
    searchResults.value = []
  } finally {
    searching.value = false
  }
}, 350)
watch(patientSearch, () => runSearch())

const problems = computed(() => {
  const list: string[] = []
  if (!selectedPatient.value) list.push(t('contracts.selectPatient'))
  if (!form.diagnosis.trim()) list.push(t('contracts.diagnosisRequired'))
  if (!lines.value.length) list.push(t('contracts.noServices'))
  if (lines.value.some((l) => !Number.isFinite(l.price) || l.price < 0 || !Number.isInteger(l.quantity) || l.quantity < 1)) list.push(t('contracts.lineInvalid'))
  if (lines.value.some((l) => l.price > l.catalogPrice)) list.push(t('contracts.priceAboveCatalog'))
  if (form.validUntil && form.validUntil < isoDate()) list.push(t('contracts.validUntilPast'))
  if (form.payerContractId && payerBlocked.value && !payerLoading.value) list.push(t('orgContracts.select.payerBlocked'))
  return list
})

async function save() {
  if (problems.value.length) {
    toast.add({ title: problems.value[0], color: 'warning', icon: 'i-lucide-circle-alert' })
    return
  }
  saving.value = true
  const body = {
    diagnosis: form.diagnosis.trim(),
    items: lines.value.map((l) => ({
      serviceId: l.serviceId,
      quantity: l.quantity,
      price: l.price,
      doctorId: l.doctorId === NO_DOCTOR ? null : l.doctorId,
    })),
    allowCredit: form.allowCredit,
    validUntil: form.validUntil || null,
    paymentTerms: form.paymentTerms.trim() || null,
    payerContractId: form.payerContractId ?? null,
  }
  try {
    const saved = isEdit.value
      ? await api.patch<PatientContract>(`/patient-contracts/${props.contract!.id}`, body)
      : await api.post<PatientContract>('/patient-contracts', { ...body, patientId: selectedPatient.value!.id })
    toast.add({ title: t(isEdit.value ? 'toast.contractUpdated' : 'toast.contractCreated'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    emit('saved', saved)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="isEdit ? t('contracts.edit') : t('contracts.create')" :ui="{ content: 'sm:max-w-4xl' }">
    <template #body>
      <div class="space-y-6">
        <section class="space-y-3">
          <h4 class="text-sm font-semibold text-highlighted">{{ t('contracts.patient') }}</h4>
          <div v-if="selectedPatient" class="flex items-center justify-between gap-3 rounded-lg border border-primary bg-primary/5 p-3">
            <div class="min-w-0">
              <p class="truncate font-medium">{{ personName(selectedPatient, true) }}</p>
              <p class="text-xs text-muted">{{ selectedPatient.patientCode }} · {{ selectedPatient.phone }}</p>
            </div>
            <UButton v-if="!isEdit" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('common.clear')" @click="selectedPatient = null" />
          </div>
          <template v-else>
            <div class="flex flex-col gap-2 sm:flex-row">
              <UInput v-model="patientSearch" icon="i-lucide-search" :loading="searching" :placeholder="t('contracts.patientSearch')" class="flex-1" autofocus />
              <UButton color="neutral" variant="outline" icon="i-lucide-user-plus" :label="t('contracts.newPatient')" @click="patientFormOpen = true" />
            </div>
            <ul v-if="searchResults.length" class="divide-y divide-default rounded-lg border border-default">
              <li v-for="p in searchResults" :key="p.id">
                <button type="button" class="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-elevated/50" @click="selectedPatient = p">
                  <span class="min-w-0">
                    <span class="block truncate font-medium">{{ personName(p, true) }}</span>
                    <span class="block text-xs text-muted">{{ p.patientCode }} · {{ p.phone }} · {{ formatDate(p.birthDate) }}</span>
                  </span>
                  <UIcon name="i-lucide-chevron-right" class="size-4 shrink-0 text-dimmed" />
                </button>
              </li>
            </ul>
          </template>
        </section>

        <UFormField :label="t('contracts.diagnosis')" required>
          <UTextarea v-model="form.diagnosis" :rows="4" autoresize :maxlength="5000" :placeholder="t('contracts.diagnosisPlaceholder')" class="w-full" />
        </UFormField>

        <ContractItemsEditor v-model="lines" :departments="catalog.departments" :doctors="doctors" :loading="lookupsLoading" />

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField :label="t('contracts.paymentTerms')" class="sm:col-span-2">
            <UTextarea v-model="form.paymentTerms" :rows="2" :maxlength="2000" :placeholder="t('contracts.paymentTermsPlaceholder')" class="w-full" />
          </UFormField>
          <UFormField :label="t('contracts.validUntil')" :hint="t('contracts.noExpiryHint')">
            <UInput v-model="form.validUntil" type="date" :min="isoDate()" class="w-full" />
          </UFormField>
          <div class="flex items-end">
            <USwitch v-model="form.allowCredit" :label="t('contracts.allowCredit')" :description="t('contracts.allowCreditHint')" />
          </div>
          <UFormField :label="t('contracts.payer')" :hint="t('orgContracts.optional')" class="sm:col-span-2">
            <OrgContractSelect
              v-model="form.payerContractId"
              v-model:loading="payerLoading"
              :patient-id="selectedPatient?.id ?? null"
              :blocked-message="t('orgContracts.select.payerBlocked')"
              clearable
              @blocked="(b) => (payerBlocked = b)"
            />
          </UFormField>
        </div>
      </div>
      <PatientFormSlideover v-model:open="patientFormOpen" :patient="null" @saved="(p) => (selectedPatient = p)" />
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-between gap-2">
        <span class="text-sm text-muted">{{ t('contracts.draftHint') }}</span>
        <div class="flex gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-save" :loading="saving" :disabled="Boolean(form.payerContractId) && payerLoading" :label="t('common.save')" @click="save" />
        </div>
      </div>
    </template>
  </UModal>
</template>
