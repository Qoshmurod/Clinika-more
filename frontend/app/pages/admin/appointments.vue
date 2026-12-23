<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { Appointment, AppointmentStatus, BookableDoctor } from '~/types/appointments'
import type { QueryParams } from '~/composables/useApi'
import { APPOINTMENT_STATUSES } from '~/types/appointments'

definePageMeta({ permissions: ['APPOINTMENTS_VIEW', 'APPOINTMENTS_MANAGE'], titleKey: 'nav.appointments' })

const { t } = useI18n()
const branches = useBranchStore()
const branchColumn = useBranchColumn()
const auth = useAuthStore()
const api = useApi()
const toast = useToast()
const { confirm } = useConfirm()
const { formatTime, formatDate, isoDate } = useDate()

const STATUS_COLOR = { BOOKED: 'info', ARRIVED: 'success', NO_SHOW: 'warning', CANCELLED: 'neutral' } as const
const statusLabel = (s: AppointmentStatus) => t(`appointments.status.${s}`)
const canManage = computed(() => auth.can('APPOINTMENTS_MANAGE'))
const canCheckIn = computed(() => canManage.value && auth.can('PAYMENTS_CREATE'))

const list = usePaginatedList<Appointment, { date: string | undefined; doctorId: string | undefined; status: string | undefined }>('/appointments', {
  filters: { date: isoDate(), doctorId: undefined, status: undefined },
  limit: 50,
  extraQuery: dayRange,
  immediate: false, // `dayRange` reads the filters of this list
})
onMounted(() => void list.refresh())
/** The API filters by a range; the page shows one day. */
function dayRange(): QueryParams {
  return { date: undefined, dateFrom: list.filters.date, dateTo: list.filters.date }
}
useIntervalFn(() => void list.refresh(), 60_000)

const doctors = ref<BookableDoctor[]>([])
const doctorsLoaded = ref(false)
onMounted(async () => {
  doctors.value = await api.get<BookableDoctor[]>('/appointments/doctors').catch(() => [])
  doctorsLoaded.value = true
})
const doctorItems = computed(() => doctors.value.map((d) => ({ value: d.id, label: d.name })))
const statusItems = computed(() => APPOINTMENT_STATUSES.map((s) => ({ value: s, label: statusLabel(s) })))

const today = computed(() => isoDate())
function shiftDay(days: number) {
  const d = new Date(`${list.filters.date || today.value}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  list.filters.date = d.toISOString().slice(0, 10)
}

const columns = computed(() => [
  ...branchColumn<Appointment>(),
  { accessorKey: 'startsAt', header: t('appointments.time') },
  { accessorKey: 'contactName', header: t('appointments.patient') },
  { id: 'doctor', header: t('appointments.doctor') },
  { id: 'service', header: t('appointments.service') },
  { accessorKey: 'status', header: t('common.status') },
  { id: 'actions', header: '' },
])

const modalOpen = ref(false)
const moving = ref<Appointment | null>(null)
function book() {
  moving.value = null
  modalOpen.value = true
}
function move(a: Appointment) {
  moving.value = a
  modalOpen.value = true
}
function onSaved(a: Appointment) {
  list.filters.date = isoDate(new Date(a.startsAt))
  void list.refresh()
}

async function cancel(a: Appointment) {
  const r = await confirm({
    title: t('appointments.cancelTitle', { name: a.contactName, time: formatTime(a.startsAt) }),
    color: 'error',
    icon: 'i-lucide-calendar-x',
    confirmLabel: t('appointments.cancel'),
    inputLabel: t('common.reason'),
    inputMaxLength: 300,
  })
  if (!r.confirmed) return
  await api.post(`/appointments/${a.id}/cancel`, { reason: r.value || undefined })
  toast.add({ title: t('appointments.cancelled'), color: 'success', icon: 'i-lucide-check' })
  void list.refresh()
}
async function noShow(a: Appointment) {
  await api.post(`/appointments/${a.id}/no-show`)
  void list.refresh()
}

const isToday = (a: Appointment) => isoDate(new Date(a.startsAt)) === today.value
/** A patient who came late can still be checked in on the same day. */
const showCheckIn = (a: Appointment) => canCheckIn.value && isToday(a) && (a.status === 'BOOKED' || a.status === 'NO_SHOW')
function actions(a: Appointment): DropdownMenuItem[][] {
  if (!canManage.value || a.status !== 'BOOKED') return []
  const main: DropdownMenuItem[] = [{ label: t('appointments.move'), icon: 'i-lucide-calendar-sync', onSelect: () => move(a) }]
  if (Date.parse(a.startsAt) <= Date.now()) main.push({ label: t('appointments.noShow'), icon: 'i-lucide-user-x', onSelect: () => void noShow(a) })
  return [main, [{ label: t('appointments.cancel'), icon: 'i-lucide-calendar-x', color: 'error', onSelect: () => void cancel(a) }]]
}
</script>

<template>
  <AppPage :title="t('nav.appointments')" :description="t('appointments.subtitle')">
    <template #actions>
      <UButton v-if="canManage && !branches.isAll" icon="i-lucide-calendar-plus" :disabled="!doctors.length" :label="t('appointments.new')" @click="book" />
    </template>
    <UAlert v-if="doctorsLoaded && !doctors.length" color="info" variant="subtle" icon="i-lucide-info" class="mb-4" :title="t('appointments.noDoctors')" :description="t('appointments.noDoctorsHint')">
      <template v-if="auth.can('DOCTORS_MANAGE')" #actions>
        <UButton to="/admin/doctors" size="sm" icon="i-lucide-stethoscope" :label="t('nav.doctors')" />
      </template>
    </UAlert>
    <ListToolbar v-model:search="list.search.value" :search-placeholder="t('appointments.searchPlaceholder')" :active-filters="list.activeFilterCount.value" @reset="list.resetFilters">
      <template #filters>
        <div class="flex items-center gap-1">
          <UButton color="neutral" variant="outline" icon="i-lucide-chevron-left" :aria-label="t('appointments.prevDay')" @click="shiftDay(-1)" />
          <UInput v-model="list.filters.date" type="date" :aria-label="t('common.date')" />
          <UButton color="neutral" variant="outline" icon="i-lucide-chevron-right" :aria-label="t('appointments.nextDay')" @click="shiftDay(1)" />
        </div>
        <FilterSelect v-model="list.filters.doctorId" :items="doctorItems" icon="i-lucide-stethoscope" />
        <FilterSelect v-model="list.filters.status" :items="statusItems" icon="i-lucide-circle-dot" />
      </template>
      <template #actions>
        <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" :loading="list.loading.value" :aria-label="t('common.refresh')" @click="list.refresh" />
      </template>
    </ListToolbar>
    <DataTable
      v-model:page="list.page.value"
      v-model:limit="list.limit.value"
      :data="list.items.value"
      :columns="columns"
      :loading="list.loading.value"
      :error="list.error.value"
      :meta="list.meta.value"
      :empty-title="t('appointments.empty')"
      empty-icon="i-lucide-calendar-clock"
      @retry="list.refresh"
    >
      <template #startsAt-cell="{ row }">
        <span class="tabular font-mono text-lg font-bold text-highlighted">{{ formatTime(row.original.startsAt) }}</span>
        <p class="tabular text-xs text-muted">{{ list.filters.date ? `– ${formatTime(row.original.endsAt)}` : formatDate(row.original.startsAt) }}</p>
      </template>
      <template #contactName-cell="{ row }">
        <p class="font-medium text-highlighted">{{ row.original.contactName }}</p>
        <p class="text-xs text-muted">{{ row.original.contactPhone }}<template v-if="row.original.patient"> · {{ row.original.patient.patientCode }}</template></p>
      </template>
      <template #doctor-cell="{ row }">
        <p>{{ row.original.doctor.name }}</p>
        <p class="text-xs text-muted">{{ row.original.doctor.specialty }} · {{ t('queues.roomShort', { room: row.original.doctor.roomNumber }) }}</p>
      </template>
      <template #service-cell="{ row }">
        <p>{{ row.original.service?.name ?? '—' }}</p>
        <p v-if="row.original.note" class="line-clamp-2 max-w-56 text-xs text-muted">{{ row.original.note }}</p>
      </template>
      <template #status-cell="{ row }">
        <div class="flex flex-wrap items-center gap-1">
          <UBadge :color="STATUS_COLOR[row.original.status]" variant="subtle">{{ statusLabel(row.original.status) }}</UBadge>
          <UBadge v-if="row.original.confirmedAt && row.original.status === 'BOOKED'" color="success" variant="subtle">{{ t('appointments.confirmed') }}</UBadge>
          <UIcon v-if="row.original.source === 'TELEGRAM'" name="i-lucide-send" class="size-4 text-info" :title="t('appointments.viaTelegram')" />
        </div>
        <p v-if="row.original.cancelReason" class="mt-0.5 line-clamp-2 max-w-48 text-xs text-muted">{{ row.original.cancelReason }}</p>
      </template>
      <template #actions-cell="{ row }">
        <div class="flex justify-end gap-1">
          <UButton v-if="showCheckIn(row.original)" size="sm" icon="i-lucide-user-check" :label="t('appointments.checkIn')" :to="{ path: '/registrar/checkout', query: { appointment: row.original.id } }" />
          <UDropdownMenu v-if="actions(row.original).length" :items="actions(row.original)" :content="{ align: 'end' }">
            <UButton color="neutral" variant="ghost" icon="i-lucide-ellipsis-vertical" :aria-label="t('common.actions')" />
          </UDropdownMenu>
        </div>
      </template>
    </DataTable>
    <AppointmentModal v-model:open="modalOpen" :appointment="moving" :doctors="doctors" :date="list.filters.date" :doctor-id="list.filters.doctorId" @saved="onSaved" />
  </AppPage>
</template>
