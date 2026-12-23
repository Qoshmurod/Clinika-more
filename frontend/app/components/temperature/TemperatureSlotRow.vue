<script setup lang="ts">
import type { TemperaturePoint, TemperatureSlot } from '~/types/temperature'

/** One expected reading: enter it, say why it was not measured, correct it, or add what was done about it. */
const props = defineProps<{ slotView: TemperatureSlot; point: TemperaturePoint; canEnter: boolean; showDay?: boolean }>()
const emit = defineEmits<{ changed: [TemperatureSlot] }>()

const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const { confirm } = useConfirm()
const { formatDate, formatDateTime } = useDate()

const text = ref('')
const saving = ref(false)
const value = computed(() => parseTemperature(text.value))
const invalid = computed(() => text.value.trim() !== '' && value.value === null)

async function send(body: Record<string, unknown>) {
  saving.value = true
  try {
    const next = await api.post<TemperatureSlot>(`/temperature-log/points/${props.point.id}/readings`, { day: props.slotView.day, shift: props.slotView.shift, ...body })
    text.value = ''
    emit('changed', next)
    if (next.state === 'OUT') await askAction(next)
  } finally {
    saving.value = false
  }
}
const save = () => (value.value === null ? undefined : send({ value: value.value }))

async function notMeasured() {
  const r = await confirm({ title: t('temperature.notMeasured'), description: t('temperature.notMeasuredHint'), inputLabel: t('common.reason'), inputRequired: true, inputMinLength: 2, inputMaxLength: 500, confirmLabel: t('common.save') })
  if (r.confirmed) await send({ note: r.value })
}

async function askAction(slot: TemperatureSlot) {
  const reading = slot.reading!
  const r = await confirm({
    title: t('temperature.outTitle', { value: reading.value ?? '', limits: temperatureLimits(reading) }),
    description: t('temperature.outHint'),
    icon: 'i-lucide-thermometer',
    color: 'warning',
    inputLabel: t('temperature.action'),
    inputRequired: true,
    inputMinLength: 2,
    inputMaxLength: 500,
    confirmLabel: t('common.save'),
  })
  if (r.confirmed) emit('changed', await api.put<TemperatureSlot>(`/temperature-log/readings/${reading.id}/action`, { action: r.value }))
}

// ---- correction ----
const open = ref(false)
const form = reactive({ value: '', note: '', action: '', reason: '' })
function startCorrection() {
  const r = props.slotView.reading!
  Object.assign(form, { value: r.value == null ? '' : String(r.value), note: r.note ?? '', action: r.action ?? '', reason: '' })
  open.value = true
}
const corrected = computed(() => parseTemperature(form.value))
const correctable = computed(() => form.reason.trim().length >= 2 && (form.value.trim() ? corrected.value !== null : form.note.trim().length >= 2))
async function correct() {
  if (!correctable.value) return
  saving.value = true
  try {
    const next = await api.put<TemperatureSlot>(`/temperature-log/readings/${props.slotView.reading!.id}`, { value: corrected.value, note: form.note, action: form.action, reason: form.reason })
    open.value = false
    emit('changed', next)
    if (next.state === 'OUT' && !next.reading?.action) await askAction(next)
  } finally {
    saving.value = false
  }
}
const canAct = computed(() => props.canEnter || auth.can('EQUIPMENT_MANAGE'))
</script>

<template>
  <div class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
    <span class="w-40 shrink-0">
      <span v-if="showDay" class="block tabular text-muted">{{ formatDate(slotView.day) }}</span>
      {{ slotView.name }} <span class="whitespace-nowrap text-xs text-muted">{{ t('temperature.until', { time: slotView.until }) }}</span>
    </span>
    <span v-if="slotView.reading" class="w-20 tabular font-semibold" :class="{ 'text-error': slotView.state === 'OUT' }">{{ slotView.reading.value == null ? '—' : `${slotView.reading.value} °C` }}</span>
    <UBadge :color="temperatureColor[slotView.state]" variant="subtle" :label="t(`temperature.state.${slotView.state}`)" />
    <form v-if="!slotView.reading && canEnter" class="flex items-center gap-1" @submit.prevent="save">
      <UInput v-model="text" size="sm" inputmode="text" placeholder="°C" class="w-20" :color="invalid ? 'error' : undefined" :highlight="invalid" :aria-label="`${slotView.name}, °C`" />
      <UButton type="submit" size="sm" icon="i-lucide-check" :aria-label="t('common.save')" :loading="saving" :disabled="value === null" />
      <UButton size="sm" color="neutral" variant="ghost" :label="t('temperature.notMeasured')" @click="notMeasured" />
    </form>
    <template v-if="slotView.reading">
      <p class="min-w-48 flex-1 text-xs text-muted">
        <template v-if="slotView.reading.createdBy">{{ slotView.reading.createdBy.lastName }} {{ slotView.reading.createdBy.firstName }}, </template>{{ formatDateTime(slotView.reading.createdAt) }}
        <span v-if="slotView.reading.isLate" class="text-warning"> · {{ t('temperature.late') }}</span>
        <span v-if="slotView.reading.note"> · {{ slotView.reading.note }}</span>
        <span v-if="slotView.reading.action" class="block text-default">{{ t('temperature.action') }}: {{ slotView.reading.action }}</span>
        <span v-if="slotView.reading.correctReason" class="block">{{ t('temperature.corrected') }}: {{ slotView.reading.correctReason }}</span>
      </p>
      <UButton v-if="slotView.state === 'OUT' && !slotView.reading.action && canAct" size="xs" color="error" variant="soft" :label="t('temperature.addAction')" @click="askAction(slotView)" />
      <UButton v-if="canEnter" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="t('temperature.correct')" @click="startCorrection" />
    </template>

    <UModal v-model:open="open" :title="t('temperature.correct')" :description="`${temperaturePointName(point)}, ${formatDate(slotView.day)}, ${slotView.name}`">
      <template #body>
        <div class="space-y-3">
          <UFormField :label="t('temperature.value')" :hint="t('temperature.emptyIsNotMeasured')"><UInput v-model="form.value" class="w-32" :color="form.value.trim() && corrected === null ? 'error' : undefined" /></UFormField>
          <UFormField :label="t('labControl.note')"><UInput v-model="form.note" :maxlength="500" class="w-full" /></UFormField>
          <UFormField :label="t('temperature.action')"><UInput v-model="form.action" :maxlength="500" class="w-full" /></UFormField>
          <UFormField :label="t('common.reason')" required><UInput v-model="form.reason" :maxlength="500" class="w-full" /></UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-save" :loading="saving" :disabled="!correctable" :label="t('common.save')" @click="correct" />
        </div>
      </template>
    </UModal>
  </div>
</template>
