<script setup lang="ts">
import type { EquipmentView } from '~/types/lab'
import type { TemperaturePoint } from '~/types/temperature'

/** Which devices are measured, their allowed range, reading times and working days. All set by the laboratory. */
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { formatDate } = useDate()

const points = ref<TemperaturePoint[]>([])
const equipment = ref<EquipmentView[]>([])
const loading = ref(true)
async function load() {
  try {
    ;[points.value, equipment.value] = await Promise.all([api.get<TemperaturePoint[]>('/temperature-log/points'), api.get<EquipmentView[]>('/equipment', { limit: 100 })])
  } finally {
    loading.value = false
  }
}
onMounted(load)

const weekdays = computed(() => [1, 2, 3, 4, 5, 6, 7].map((value) => ({ value, label: t(`weekdaysShort.${value}`) })))
const days = (p: TemperaturePoint) => (p.schedule.weekdays.length === 7 ? t('temperature.everyDay') : weekdays.value.filter((d) => p.schedule.weekdays.includes(d.value)).map((d) => d.label).join(', '))
const equipmentItems = computed(() => equipment.value.filter((e) => e.status !== 'DECOMMISSIONED' || e.id === form.equipmentId).map((e) => ({ value: e.id, label: [e.name, e.inventoryNumber].filter(Boolean).join(' · ') })))

const open = ref(false)
const saving = ref(false)
const editing = ref<TemperaturePoint | null>(null)
const form = reactive({ equipmentId: undefined as string | undefined, name: '', low: '', high: '', shifts: [] as { name: string; until: string }[], weekdays: [] as number[], isActive: true })
function edit(p: TemperaturePoint | null) {
  editing.value = p
  const s = p?.schedule
  Object.assign(form, {
    equipmentId: p?.equipment.id,
    name: p?.name ?? '',
    low: s?.low?.toString() ?? '',
    high: s?.high?.toString() ?? '',
    shifts: s?.shifts.map((x) => ({ ...x })) ?? [{ name: '', until: '' }],
    weekdays: s ? [...s.weekdays] : [1, 2, 3, 4, 5, 6, 7],
    isActive: p?.isActive ?? true,
  })
  open.value = true
}
const toggleDay = (d: number) => (form.weekdays = form.weekdays.includes(d) ? form.weekdays.filter((x) => x !== d) : [...form.weekdays, d])
const limitOk = (v: string) => !v.trim() || parseTemperature(v) !== null
const valid = computed(() => !!form.equipmentId && !!(form.low.trim() || form.high.trim()) && limitOk(form.low) && limitOk(form.high) && form.shifts.length > 0 && form.shifts.every((s) => s.name.trim() && s.until) && form.weekdays.length > 0)
async function save() {
  if (!valid.value) return
  saving.value = true
  try {
    const body = { ...form, low: parseTemperature(form.low), high: parseTemperature(form.high) }
    await (editing.value ? api.put(`/temperature-log/points/${editing.value.id}`, body) : api.post('/temperature-log/points', body))
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    await load()
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PageSection :title="t('temperature.views.points')" :description="t('temperature.pointsHint')" icon="i-lucide-settings-2">
    <template #actions>
      <UButton size="sm" icon="i-lucide-plus" :label="t('temperature.addPoint')" @click="edit(null)" />
    </template>
    <div v-if="loading" class="space-y-2"><USkeleton v-for="i in 3" :key="i" class="h-10" /></div>
    <EmptyState v-else-if="!points.length" icon="i-lucide-thermometer" :title="t('temperature.empty')" :description="t('temperature.emptyHint')" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="p in points" :key="p.id" class="flex flex-wrap items-center gap-3 py-2 text-sm" :class="{ 'opacity-60': !p.isActive }">
        <div class="min-w-56 flex-1">
          <p class="font-medium text-highlighted">{{ temperaturePointName(p) }}</p>
          <p class="text-xs text-muted">{{ p.schedule.shifts.map((s) => `${s.name} ${t('temperature.until', { time: s.until })}`).join(' · ') }} · {{ days(p) }}</p>
        </div>
        <span class="tabular">{{ temperatureLimits(p.schedule) }}</span>
        <span class="text-xs text-muted">{{ t('temperature.validFrom', { date: formatDate(p.schedule.validFrom) }) }}</span>
        <UBadge v-if="!p.isActive" color="neutral" variant="subtle" :label="t('common.inactive')" />
        <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="t('common.edit')" @click="edit(p)" />
      </li>
    </ul>

    <UModal v-model:open="open" :title="editing ? temperaturePointName(editing) : t('temperature.addPoint')" :description="editing ? t('temperature.changeHint') : ''">
      <template #body>
        <div class="space-y-4">
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField :label="t('temperature.device')" required :help="equipment.length ? undefined : t('temperature.noDevices')"><USelectMenu v-model="form.equipmentId" :items="equipmentItems" value-key="value" :disabled="!!editing" class="w-full" /></UFormField>
            <UFormField :label="t('temperature.chamber')" ><UInput v-model="form.name" :placeholder="t('temperature.chamberHint')" :maxlength="100" class="w-full" /></UFormField>
            <UFormField :label="t('temperature.low')"><UInput v-model="form.low" class="w-full" :color="limitOk(form.low) ? undefined : 'error'" /></UFormField>
            <UFormField :label="t('temperature.high')"><UInput v-model="form.high" class="w-full" :color="limitOk(form.high) ? undefined : 'error'" /></UFormField>
          </div>
          <p class="text-xs text-muted">{{ t('temperature.limitsHint') }}</p>
          <UFormField :label="t('temperature.shifts')" required :help="t('temperature.shiftsHint')">
            <div class="space-y-2">
              <div v-for="(s, i) in form.shifts" :key="i" class="flex items-center gap-2">
                <UInput v-model="s.name" :maxlength="30" :placeholder="t('temperature.shiftName')" class="flex-1" />
                <UInput v-model="s.until" type="time" class="w-32" :aria-label="t('temperature.shiftUntil')" />
                <UButton color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('common.remove')" :disabled="form.shifts.length === 1" @click="form.shifts.splice(i, 1)" />
              </div>
              <UButton v-if="form.shifts.length < 6" size="xs" color="neutral" variant="outline" icon="i-lucide-plus" :label="t('temperature.addShift')" @click="form.shifts.push({ name: '', until: '' })" />
            </div>
          </UFormField>
          <UFormField :label="t('temperature.weekdays')" required>
            <div class="flex flex-wrap gap-1">
              <UButton v-for="d in weekdays" :key="d.value" size="xs" :color="form.weekdays.includes(d.value) ? 'primary' : 'neutral'" :variant="form.weekdays.includes(d.value) ? 'soft' : 'outline'" :label="d.label" :aria-pressed="form.weekdays.includes(d.value)" @click="toggleDay(d.value)" />
            </div>
          </UFormField>
          <USwitch v-if="editing" v-model="form.isActive" :label="t('temperature.isActive')" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-save" :loading="saving" :disabled="!valid" :label="t('common.save')" @click="save" />
        </div>
      </template>
    </UModal>
  </PageSection>
</template>
