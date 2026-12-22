<script setup lang="ts">
import type { Doctor, EditPaymentDto, KioskCatalog, Payment, PaymentMethod, Service } from '~/types/api'
import { PAYMENT_METHODS } from '~/types/api'
import { MAX_CHECKOUT_ITEMS } from '~/utils/constants'

/** Payment edit (spec §5.3): services, method, contract, paid amount — reason required. The backend has the final say. */
const props = defineProps<{ payment: Payment | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [Payment] }>()
const { t, locale } = useI18n()
const api = useApi()
const labels = useLabels()
const { format } = useMoney()

interface Line {
  serviceId: string
  doctorId: string | undefined
  measure?: number
  /** Original saved amount/measure of an existing measured line: kept as is while the measure is untouched. */
  amount?: number
  origMeasure?: number
  /** Sold in a package: kept only while every line of that package stays on the payment. */
  packageId?: string
}
const catalog = ref<KioskCatalog>({ departments: [] })
const doctors = ref<Doctor[]>([])
const loading = ref(false)
/** Catalogue / doctors could not be read (e.g. PAYMENTS_EDIT without PAYMENTS_CREATE / APPOINTMENTS_VIEW). */
const lookupFailed = ref(false)
const busy = ref(false)

const lines = ref<Line[]>([])
const method = ref<PaymentMethod>('CASH')
const contractId = ref<string | undefined>()
/** OrgContractSelect: the chosen contract is unusable for this patient (or its options are still loading). */
const contractBlocked = ref(false)
const paidAmount = ref(0)
const paidTouched = ref(false)
const reason = ref('')
const pickerOpen = ref(false)
const pickerSelection = ref<string[]>([])

const serviceMap = computed(() => {
  const m = new Map<string, Service & { departmentName: string }>()
  for (const d of catalog.value.departments) {
    const depName = locale.value === 'ru' && d.nameRu ? d.nameRu : d.name
    for (const s of d.services) m.set(s.id, { ...s, departmentName: depName })
  }
  return m
})
const doctorsFor = (serviceId: string) => doctors.value.filter((d) => d.isAvailable && d.services?.some((s) => s.id === serviceId))
const lineKey = (l: { serviceId: string; doctorId: string | null | undefined; measure?: number | null }) => `${l.serviceId}:${l.doctorId ?? ''}:${l.measure ?? ''}`
const sameMultiset = (a: string[], b: string[]) => {
  const x = [...a].sort()
  const y = [...b].sort()
  return x.length === y.length && x.every((k, i) => k === y[i])
}

const originalKeys = computed(() => (props.payment?.items ?? []).map(lineKey))
const itemsChanged = computed(() => !sameMultiset(lines.value.map(lineKey), originalKeys.value))
/** Existing lines keep their snapshot price/name; new lines use the catalogue. */
const lineInfo = (l: Line) => {
  const original = props.payment?.items.find((i) => i.serviceId === l.serviceId)
  const svc = serviceMap.value.get(l.serviceId)
  return {
    name: svc ? (locale.value === 'ru' && svc.nameRu ? svc.nameRu : svc.name) : (original?.serviceName ?? '—'),
    price: itemsChanged.value ? (svc?.price ?? original?.price ?? 0) : (original?.price ?? svc?.price ?? 0),
    available: !!svc,
  }
}
const unitOf = (l: Line) => (serviceMap.value.get(l.serviceId) as { unit?: string } | undefined)?.unit ?? props.payment?.items.find((i) => i.serviceId === l.serviceId)?.unit
const isMeasured = (l: Line) => {
  const u = unitOf(l)
  return !!u && u !== 'DONA'
}
const untouched = (l: Line) => isMeasured(l) && l.amount != null && l.origMeasure != null && Number(l.measure) === Number(l.origMeasure)
/** All lines of the line's package are still there (the server then shares the package price over them again). */
const packageIntact = (l: Line) =>
  !!l.packageId && lines.value.filter((x) => x.packageId === l.packageId).length === (props.payment?.items ?? []).filter((i) => i.packageId === l.packageId).length
const lineAmount = (l: Line) => (packageIntact(l) ? Number(props.payment?.items.find((i) => i.serviceId === l.serviceId)?.amount ?? 0) : untouched(l) ? Number(l.amount) : isMeasured(l) ? Math.round(lineInfo(l).price * Number(l.measure ?? 0) * 100) / 100 : lineInfo(l).price)
const total = computed(() => (itemsChanged.value ? lines.value.reduce((sum, l) => sum + lineAmount(l), 0) : (props.payment?.totalAmount ?? 0)))

// Same limits the backend applies (payment-edit-rules.ts) — shown as hints, the backend still decides
const paymentMovements = computed(() => (props.payment?.transactions ?? []).filter((tx) => tx.type === 'PAYMENT').length)
const moneyLocked = computed(() => paymentMovements.value > 1)
const ticketsStarted = computed(() => (props.payment?.queueTickets ?? []).some((tk) => !['WAITING', 'CANCELLED'].includes(tk.status)))
/** Services stay read-only when a ticket was called or the catalogue is not readable; method / amount still edit. */
const servicesLocked = computed(() => ticketsStarted.value || lookupFailed.value)

const methodItems = computed(() => PAYMENT_METHODS.map((m) => ({ value: m, label: labels.paymentMethod(m), icon: PAYMENT_METHOD_ICON[m] })))

watch(total, (v) => {
  if (!paidTouched.value) paidAmount.value = Math.min(props.payment?.paidAmount ?? 0, v)
  if (paidAmount.value > v) paidAmount.value = v
})

async function loadLookups() {
  loading.value = true
  lookupFailed.value = false
  try {
    const [cat, docs] = await Promise.all([api.get<KioskCatalog>('/kiosk/catalog'), api.get<Doctor[]>('/doctors', { available: true, limit: 100 })])
    catalog.value = cat
    doctors.value = docs
  } catch {
    lookupFailed.value = true
  } finally {
    loading.value = false
  }
}

watch(open, (isOpen) => {
  const p = props.payment
  if (!isOpen || !p) return
  lines.value = p.items.map((i) => ({ serviceId: i.serviceId, doctorId: i.doctorId ?? undefined, measure: i.measure ?? undefined, amount: i.measure ? i.amount : undefined, origMeasure: i.measure ?? undefined, packageId: i.packageId ?? undefined }))
  method.value = p.method
  contractId.value = p.contract?.id
  paidAmount.value = p.paidAmount
  paidTouched.value = false
  reason.value = ''
  pickerOpen.value = false
  void loadLookups()
})

function openPicker() {
  pickerSelection.value = lines.value.map((l) => l.serviceId)
  pickerOpen.value = true
}
function applyPicker() {
  const keep = lines.value.filter((l) => pickerSelection.value.includes(l.serviceId))
  const added = pickerSelection.value
    .filter((id) => !keep.some((l) => l.serviceId === id))
    .map((id) => {
      const options = doctorsFor(id)
      return { serviceId: id, doctorId: options.length === 1 ? options[0]?.id : undefined }
    })
  lines.value = [...keep, ...added].slice(0, MAX_CHECKOUT_ITEMS)
  pickerOpen.value = false
}
function removeLine(idx: number) {
  lines.value.splice(idx, 1)
}
function setPaid(v: number | null | undefined) {
  paidTouched.value = true
  paidAmount.value = Math.max(0, Math.min(total.value, Number(v ?? 0)))
}

const reasonError = computed(() => {
  const n = reason.value.trim().length
  if (n > 0 && n < 3) return t('common.reasonTooShort', { min: 3 })
  if (n > 500) return t('common.reasonTooLong', { max: 500 })
  return undefined
})

const invalid = computed(() => {
  if (reason.value.trim().length < 3 || reason.value.trim().length > 500) return true
  if (!lines.value.length || lines.value.some((l) => !l.doctorId)) return true
  if (itemsChanged.value && lines.value.some((l) => !lineInfo(l).available)) return true
  if (method.value === 'CONTRACT' && (!contractId.value || contractBlocked.value)) return true
  return paidAmount.value < 0 || paidAmount.value > total.value || lines.value.some((l) => isMeasured(l) && (!(Number(l.measure) > 0) || (unitOf(l) === 'OCHKO' && !Number.isInteger(Number(l.measure)))))
})

async function submit() {
  const p = props.payment
  if (!p || invalid.value) return
  const body: EditPaymentDto = { reason: reason.value.trim() }
  if (itemsChanged.value) body.items = lines.value.map((l) => ({ serviceId: l.serviceId, doctorId: l.doctorId ?? '', ...(packageIntact(l) ? { packageId: l.packageId } : {}), ...(isMeasured(l) ? (untouched(l) ? { receivedAmount: Number(l.amount) } : { measure: Number(l.measure) }) : {}) }))
  if (method.value !== p.method) body.method = method.value
  if (method.value === 'CONTRACT') body.contractId = contractId.value
  if (paidTouched.value && paidAmount.value !== p.paidAmount) body.paidAmount = paidAmount.value
  busy.value = true
  try {
    const saved = await api.patch<Payment>(`/payments/${p.id}`, body)
    open.value = false
    emit('saved', saved)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="props.payment ? t('payments.editTitle', { n: props.payment.receiptNumber }) : t('payments.edit')" :ui="{ content: 'sm:max-w-2xl' }">
    <template #body>
      <div v-if="props.payment" class="space-y-5">
        <!-- Services -->
        <div>
          <div class="mb-2 flex items-center justify-between gap-2">
            <h4 class="text-sm font-semibold text-highlighted">{{ t('payments.services') }}</h4>
            <UButton v-if="!servicesLocked && !pickerOpen" size="sm" variant="soft" icon="i-lucide-list-plus" :loading="loading" :label="t('payments.editServices')" @click="openPicker" />
          </div>
          <UAlert v-if="ticketsStarted" color="warning" variant="subtle" icon="i-lucide-lock" :title="t('payments.blocked.TICKETS_IN_PROGRESS')" class="mb-2" />
          <UAlert
            v-else-if="lookupFailed"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-alert"
            :title="t('payments.servicesUnavailable')"
            :description="t('payments.servicesUnavailableHint')"
            class="mb-2"
          />
          <div v-if="pickerOpen" class="space-y-3 rounded-lg border border-default p-3">
            <ServicePicker v-model="pickerSelection" :departments="catalog.departments" :loading="loading" />
            <div class="flex justify-end gap-2">
              <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="pickerOpen = false" />
              <UButton icon="i-lucide-check" :label="t('common.apply')" @click="applyPicker" />
            </div>
          </div>
          <ul v-else class="divide-y divide-default rounded-lg border border-default">
            <li v-for="(line, idx) in lines" :key="line.serviceId" class="grid gap-2 px-3 py-2.5 text-sm sm:grid-cols-[1fr_240px_auto] sm:items-center">
              <div class="min-w-0">
                <p class="truncate font-medium">{{ lineInfo(line).name }}</p>
                <MoneyText :value="lineInfo(line).price" class="text-xs text-muted" />
                <UInputNumber v-if="isMeasured(line)" v-model="line.measure" :min="unitOf(line) === 'OCHKO' ? 1 : 0.001" :step="unitOf(line) === 'OCHKO' ? 1 : 0.5" :step-snapping="false" :format-options="{ maximumFractionDigits: unitOf(line) === 'OCHKO' ? 0 : 3 }" class="mt-1 w-36" />
              </div>
              <USelect
                v-if="!servicesLocked"
                v-model="line.doctorId"
                :items="doctorsFor(line.serviceId).map((d) => ({ value: d.id, label: `${doctorName(d)} · ${t('queues.roomShort', { room: d.roomNumber })}` }))"
                :placeholder="doctorsFor(line.serviceId).length ? t('checkout.chooseDoctor') : t('checkout.noDoctor')"
                :disabled="!doctorsFor(line.serviceId).length"
                icon="i-lucide-stethoscope"
                size="sm"
                class="w-full"
              />
              <span v-else class="text-xs text-muted">{{ doctorName(props.payment.items.find((i) => i.serviceId === line.serviceId)?.doctor) }}</span>
              <UButton
                v-if="!servicesLocked"
                color="error"
                variant="ghost"
                size="sm"
                icon="i-lucide-trash-2"
                :disabled="lines.length <= 1"
                :aria-label="t('common.remove')"
                class="justify-self-end"
                @click="removeLine(idx)"
              />
            </li>
          </ul>
          <p v-if="itemsChanged" class="mt-2 text-xs text-warning">{{ t('payments.editTicketsHint') }}</p>
        </div>

        <!-- Method / contract / paid -->
        <UAlert v-if="moneyLocked" color="info" variant="subtle" icon="i-lucide-info" :title="t('payments.blocked.MULTIPLE_MOVEMENTS')" />
        <UFormField :label="t('payments.method')">
          <URadioGroup
            v-model="method"
            :items="methodItems"
            :disabled="moneyLocked"
            orientation="horizontal"
            variant="card"
            indicator="hidden"
            :ui="{ fieldset: 'grid gap-2 grid-cols-2 sm:grid-cols-4' }"
          />
        </UFormField>
        <UFormField v-if="method === 'CONTRACT'" :label="t('orgContracts.select.label')" required>
          <!-- same options and membership rule as checkout; the saved contract stays selectable (not re-checked unless changed) -->
          <OrgContractSelect
            v-model="contractId"
            :patient-id="props.payment.patientId"
            :keep="props.payment.method === 'CONTRACT' ? props.payment.contract : null"
            @blocked="(b) => (contractBlocked = b)"
          />
        </UFormField>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField :label="t('payments.paid')" :hint="t('payments.maxAmount', { amount: format(total) })">
            <UInputNumber
              :model-value="paidAmount"
              :min="0"
              :max="total"
              :step="1000" :step-snapping="false"
              :disabled="moneyLocked"
              class="w-full"
              :format-options="{ useGrouping: true, maximumFractionDigits: 2 }"
              @update:model-value="setPaid"
            />
          </UFormField>
          <div class="grid grid-cols-2 gap-2 text-sm">
            <div class="rounded-lg bg-elevated/60 p-2.5">
              <p class="text-xs text-muted">{{ t('common.total') }}</p>
              <MoneyText :value="total" class="font-semibold" />
            </div>
            <div class="rounded-lg bg-warning/10 p-2.5">
              <p class="text-xs text-muted">{{ t('payments.remaining') }}</p>
              <MoneyText :value="Math.max(0, total - paidAmount)" class="font-semibold text-warning" />
            </div>
          </div>
        </div>

        <UFormField :label="t('common.reason')" required :hint="t('payments.editReasonHint')" :error="reasonError">
          <UTextarea v-model="reason" :rows="2" class="w-full" />
        </UFormField>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton :loading="busy" :disabled="invalid || pickerOpen" icon="i-lucide-check" :label="t('common.save')" @click="submit" />
      </div>
    </template>
  </UModal>
</template>
