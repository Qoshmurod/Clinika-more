<script setup lang="ts">
import type { BookingSettings, BookingSettingsView, ScheduleException } from '~/types/appointments'

/** Advance booking of one doctor: on / off, visit length, break, days off and days with other hours. */
const props = defineProps<{ doctorId: string | null; doctorName: string }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { formatDate, isoDate } = useDate()

const open = computed({ get: () => !!props.doctorId, set: (v: boolean) => !v && emit('close') })
const form = reactive<BookingSettings>({ enabled: false, online: false, slotMinutes: 20, breakStart: null, breakEnd: null, horizonDays: 30 })
const exceptions = ref<ScheduleException[]>([])
const special = reactive({ day: '', off: true, startTime: '09:00', endTime: '13:00', note: '' })
const loading = ref(false)
const saving = ref(false)
const base = computed(() => `/appointments/settings/${props.doctorId}`)

/** Postgres returns times with seconds. */
const hm = (v: string | null) => v?.slice(0, 5) ?? null
function show(view: BookingSettingsView) {
  Object.assign(form, view.settings, { breakStart: hm(view.settings.breakStart), breakEnd: hm(view.settings.breakEnd) })
  exceptions.value = view.exceptions
}
watch(
  () => props.doctorId,
  async (id) => {
    if (!id) return
    exceptions.value = []
    Object.assign(special, { day: '', off: true, note: '' })
    loading.value = true
    try {
      show(await api.get<BookingSettingsView>(base.value, undefined, { toastError: true }))
    } catch {
      emit('close')
    } finally {
      loading.value = false
    }
  },
)

async function save() {
  saving.value = true
  try {
    await api.put<BookingSettingsView>(base.value, { ...form, slotMinutes: Number(form.slotMinutes), horizonDays: Number(form.horizonDays), breakStart: form.breakStart || null, breakEnd: form.breakEnd || null })
    toast.add({ title: t('appointments.settings.saved'), color: 'success', icon: 'i-lucide-check' })
    emit('close')
  } finally {
    saving.value = false
  }
}

/** Special days are saved at once, apart from the form above. */
async function addDay() {
  if (!special.day) return
  saving.value = true
  try {
    const view = await api.put<BookingSettingsView>(`${base.value}/days`, {
      day: special.day,
      startTime: special.off ? null : special.startTime,
      endTime: special.off ? null : special.endTime,
      note: special.note.trim() || null,
    })
    exceptions.value = view.exceptions
    if (view.affected) toast.add({ title: t('appointments.settings.affected', { n: view.affected, date: formatDate(special.day) }), color: 'warning', icon: 'i-lucide-triangle-alert', duration: 10_000 })
    Object.assign(special, { day: '', note: '' })
  } finally {
    saving.value = false
  }
}
async function removeDay(day: string) {
  exceptions.value = (await api.del<BookingSettingsView>(`${base.value}/days/${day}`)).exceptions
}
</script>

<template>
  <UModal v-model:open="open" :title="t('appointments.settings.title')" :description="props.doctorName" :ui="{ content: 'max-w-xl' }">
    <template #body>
      <USkeleton v-if="loading" class="h-64" />
      <div v-else class="space-y-5">
        <div class="space-y-3">
          <USwitch v-model="form.enabled" :label="t('appointments.settings.enabled')" :description="t('appointments.settings.enabledHint')" />
          <USwitch v-model="form.online" :disabled="!form.enabled" :label="t('appointments.settings.online')" :description="t('appointments.settings.onlineHint')" />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <UFormField :label="t('appointments.settings.slotMinutes')"><UInput v-model.number="form.slotMinutes" type="number" min="5" max="240" step="5" class="w-full" /></UFormField>
          <UFormField :label="t('appointments.settings.horizonDays')"><UInput v-model.number="form.horizonDays" type="number" min="1" max="180" class="w-full" /></UFormField>
          <UFormField :label="t('appointments.settings.breakStart')"><UInput :model-value="form.breakStart ?? ''" type="time" class="w-full" @update:model-value="(v) => (form.breakStart = String(v) || null)" /></UFormField>
          <UFormField :label="t('appointments.settings.breakEnd')"><UInput :model-value="form.breakEnd ?? ''" type="time" class="w-full" @update:model-value="(v) => (form.breakEnd = String(v) || null)" /></UFormField>
        </div>
        <div class="space-y-3 border-t border-default pt-4">
          <div>
            <p class="font-medium text-highlighted">{{ t('appointments.settings.specialDays') }}</p>
            <p class="text-xs text-muted">{{ t('appointments.settings.specialDaysHint') }}</p>
          </div>
          <ul v-if="exceptions.length" class="divide-y divide-default rounded-lg border border-default">
            <li v-for="e in exceptions" :key="e.day" class="flex items-center gap-3 px-3 py-1.5 text-sm">
              <span class="tabular font-medium">{{ formatDate(e.day) }}</span>
              <span class="min-w-0 flex-1 truncate text-muted">{{ e.startTime ? `${hm(e.startTime)}–${hm(e.endTime)}` : t('doctor.dayOff') }}<template v-if="e.note"> · {{ e.note }}</template></span>
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('common.remove')" @click="removeDay(e.day)" />
            </li>
          </ul>
          <div class="flex flex-wrap items-end gap-3">
            <UFormField :label="t('common.date')"><UInput v-model="special.day" type="date" :min="isoDate()" /></UFormField>
            <template v-if="!special.off">
              <UInput v-model="special.startTime" type="time" :aria-label="t('appointments.settings.from')" />
              <UInput v-model="special.endTime" type="time" :aria-label="t('appointments.settings.to')" />
            </template>
            <UCheckbox v-model="special.off" :label="t('doctor.dayOff')" class="pb-1.5" />
            <UInput v-model="special.note" :maxlength="200" :placeholder="t('appointments.note')" class="min-w-32 flex-1" />
            <UButton color="neutral" variant="outline" icon="i-lucide-plus" :disabled="!special.day" :loading="saving" :label="t('appointments.settings.addDay')" @click="addDay" />
          </div>
        </div>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="emit('close')" />
        <UButton icon="i-lucide-save" :loading="saving" :disabled="loading" :label="t('common.save')" @click="save" />
      </div>
    </template>
  </UModal>
</template>
