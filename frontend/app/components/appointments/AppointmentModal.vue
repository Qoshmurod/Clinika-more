<script setup lang="ts">
import type { Patient } from '~/types/api'
import type { Appointment, BookableDoctor } from '~/types/appointments'
import { ApiError } from '~/utils/api-error'
import { formatUzPhone, isCompletePhone, normalizePhone } from '~/utils/phone'

/** Books a patient or a caller, or (with `appointment`) moves an existing booking. */
const props = defineProps<{ appointment?: Appointment | null; doctors: BookableDoctor[]; date?: string; doctorId?: string }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [Appointment] }>()

const { t, locale } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { isoDate, formatDate, formatTime } = useDate()

const canSearch = auth.can('PATIENTS_VIEW')
const form = reactive({
  who: 'caller' as 'caller' | 'patient',
  contactName: '',
  contactPhone: '',
  doctorId: undefined as string | undefined,
  serviceId: undefined as string | undefined,
  date: '',
  startsAt: undefined as string | undefined,
  note: '',
})
const patient = ref<Patient | null>(null)
const search = ref('')
const found = ref<Patient[]>([])
const searching = ref(false)
const saving = ref(false)
const tried = ref(false)
const slots = ref<{ reload: () => Promise<void> } | null>(null)

watch(
  open,
  (o) => {
    if (!o) return
    const a = props.appointment
    Object.assign(form, {
      who: canSearch ? 'patient' : 'caller',
      contactName: '',
      contactPhone: '',
      doctorId: a?.doctor.id ?? props.doctorId ?? (props.doctors.length === 1 ? props.doctors[0]?.id : undefined),
      serviceId: a?.service?.id,
      date: a ? isoDate(new Date(a.startsAt)) : (props.date ?? isoDate()),
      startsAt: a?.startsAt,
      note: a?.note ?? '',
    })
    if (form.date < isoDate()) form.date = isoDate()
    patient.value = null
    search.value = ''
    found.value = []
    tried.value = false
  },
  { immediate: true },
)

const doctor = computed(() => props.doctors.find((d) => d.id === form.doctorId))
const doctorItems = computed(() => props.doctors.map((d) => ({ value: d.id, label: `${d.name} · ${d.specialty}` })))
const serviceItems = computed(() => (doctor.value?.services ?? []).map((s) => ({ value: s.id, label: locale.value === 'ru' && s.nameRu ? s.nameRu : s.name })))
const lastDay = computed(() => isoDate(new Date(Date.now() + (doctor.value?.horizonDays ?? 180) * 86_400_000)))
watch(doctor, (d) => {
  if (form.serviceId && d && !d.services.some((s) => s.id === form.serviceId)) form.serviceId = undefined
})

const runSearch = useDebounceFn(async () => {
  const q = search.value.trim()
  if (q.length < 2) {
    found.value = []
    return
  }
  searching.value = true
  try {
    const rows = (await api.list<Patient>('/patients', { search: q, limit: 6 })).data
    if (q === search.value.trim()) found.value = rows
  } catch {
    found.value = []
  } finally {
    searching.value = false
  }
}, 350)
watch(search, () => void runSearch())

const phone = computed(() => normalizePhone(form.contactPhone))
/** A registered patient without a number in the card still needs one to be called back. */
const needsPhone = computed(() => form.who === 'caller' || (!!patient.value && !patient.value.phone))
const problems = computed(() => ({
  patient: !props.appointment && form.who === 'patient' && !patient.value,
  name: !props.appointment && form.who === 'caller' && form.contactName.trim().length < 2,
  phone: !props.appointment && needsPhone.value && !isCompletePhone(form.contactPhone),
  doctor: !form.doctorId,
  time: !form.startsAt,
}))
const errorOf = (key: keyof typeof problems.value) => (tried.value && problems.value[key] ? t('validation.required') : undefined)

async function save() {
  tried.value = true
  if (Object.values(problems.value).some(Boolean)) return
  saving.value = true
  const visit = { doctorId: form.doctorId, serviceId: form.serviceId ?? null, startsAt: form.startsAt, note: form.note.trim() || null }
  try {
    const saved = props.appointment
      ? await api.patch<Appointment>(`/appointments/${props.appointment.id}`, visit)
      : await api.post<Appointment>('/appointments', {
          ...visit,
          ...(form.who === 'patient' ? { patientId: patient.value?.id } : { contactName: form.contactName.trim() }),
          ...(needsPhone.value ? { contactPhone: phone.value } : {}),
        })
    toast.add({ title: t('appointments.saved', { date: formatDate(saved.startsAt), time: formatTime(saved.startsAt) }), color: 'success', icon: 'i-lucide-calendar-check' })
    open.value = false
    emit('saved', saved)
  } catch (e) {
    // Someone else took the time meanwhile: show what is still free
    if (e instanceof ApiError && e.code === 'SLOT_TAKEN') await slots.value?.reload()
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="props.appointment ? t('appointments.moveTitle') : t('appointments.new')"
    :description="props.appointment ? `${props.appointment.contactName} · ${props.appointment.contactPhone}` : t('appointments.newHint')"
    :ui="{ content: 'max-w-2xl' }"
  >
    <template #body>
      <div class="space-y-5">
        <div v-if="!props.appointment" class="space-y-3">
          <UTabs
            v-if="canSearch"
            v-model="form.who"
            :content="false"
            size="sm"
            :items="[
              { value: 'patient', label: t('appointments.registered'), icon: 'i-lucide-user-search' },
              { value: 'caller', label: t('appointments.caller'), icon: 'i-lucide-phone' },
            ]"
          />
          <template v-if="form.who === 'patient'">
            <div v-if="patient" class="flex items-center justify-between rounded-lg border border-primary bg-primary/5 p-3">
              <span>
                <span class="block font-medium">{{ personName(patient, true) }}</span>
                <span class="block text-xs text-muted">{{ patient.patientCode }} · {{ patient.phone ?? '—' }}</span>
              </span>
              <UButton color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('common.clear')" @click="patient = null" />
            </div>
            <UFormField v-else :error="errorOf('patient')">
              <UInput v-model="search" icon="i-lucide-search" :loading="searching" :placeholder="t('patients.searchPlaceholder')" class="w-full" autofocus />
              <ul v-if="found.length" class="mt-2 divide-y divide-default rounded-lg border border-default">
                <li v-for="p in found" :key="p.id">
                  <button type="button" class="w-full px-3 py-2 text-left hover:bg-elevated/50" @click="patient = p">
                    <span class="block font-medium">{{ personName(p, true) }}</span>
                    <span class="block text-xs text-muted">{{ p.patientCode }} · {{ p.phone }} · {{ formatDate(p.birthDate) }}</span>
                  </button>
                </li>
              </ul>
              <p v-else-if="search.trim().length >= 2 && !searching" class="mt-2 text-sm text-muted">{{ t('patients.notFound') }}</p>
            </UFormField>
          </template>
          <div v-if="form.who === 'caller' || (patient && needsPhone)" class="grid gap-3 sm:grid-cols-2">
            <UFormField v-if="form.who === 'caller'" :label="t('appointments.contactName')" required :error="errorOf('name')">
              <UInput v-model="form.contactName" :maxlength="200" class="w-full" />
            </UFormField>
            <UFormField :label="t('person.phone')" required :error="errorOf('phone')">
              <UInput v-model="form.contactPhone" type="tel" icon="i-lucide-phone" placeholder="+998 90 123 45 67" class="w-full" @blur="form.contactPhone && (form.contactPhone = formatUzPhone(form.contactPhone))" />
            </UFormField>
          </div>
        </div>

        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField :label="t('appointments.doctor')" required :error="errorOf('doctor')" class="sm:col-span-2">
            <USelectMenu v-model="form.doctorId" :items="doctorItems" value-key="value" icon="i-lucide-stethoscope" :placeholder="t('common.select')" class="w-full" />
          </UFormField>
          <UFormField :label="t('appointments.service')">
            <USelectMenu v-model="form.serviceId" :items="serviceItems" value-key="value" clear :disabled="!doctor" :placeholder="t('appointments.anyService')" class="w-full" />
          </UFormField>
          <UFormField :label="t('common.date')" required>
            <UInput v-model="form.date" type="date" :min="isoDate()" :max="lastDay" class="w-full" />
          </UFormField>
        </div>
        <UFormField :label="t('appointments.time')" required :error="errorOf('time')">
          <SlotPicker ref="slots" v-model="form.startsAt" :doctor-id="form.doctorId" :date="form.date" :service-id="form.serviceId" :except-id="props.appointment?.id" />
        </UFormField>
        <UFormField :label="t('appointments.note')">
          <UTextarea v-model="form.note" :rows="2" :maxlength="500" class="w-full" />
        </UFormField>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton icon="i-lucide-calendar-check" :loading="saving" :label="props.appointment ? t('common.save') : t('appointments.book')" @click="save" />
      </div>
    </template>
  </UModal>
</template>
