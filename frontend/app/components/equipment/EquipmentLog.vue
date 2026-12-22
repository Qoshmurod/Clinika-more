<script setup lang="ts">
import type { EquipmentEventType, EquipmentEventView, EquipmentView } from '~/types/lab'

/** A device's log, and a form to record a verification, service, repair or note. */
const props = defineProps<{ item: EquipmentView | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { isoDate, formatDate } = useDate()
const { formatAmount } = useMoney()

const events = ref<EquipmentEventView[]>([])
const form = reactive({ type: 'VERIFICATION' as EquipmentEventType, doneOn: '', validUntil: '', documentNumber: '', performedBy: '', cost: '', note: '' })
const saving = ref(false)
const canManage = computed(() => auth.can('EQUIPMENT_MANAGE'))
async function load() {
  if (props.item) events.value = await api.get<EquipmentEventView[]>(`/equipment/${props.item.id}/events`)
}
watch(open, (o) => {
  if (!o) return
  Object.assign(form, { type: 'VERIFICATION', doneOn: isoDate(), validUntil: '', documentNumber: '', performedBy: '', cost: '', note: '' })
  void load()
})
const typeItems = computed(() => (['VERIFICATION', 'SERVICE', 'REPAIR', 'NOTE'] as const).map((v) => ({ value: v, label: t(`equipment.event.${v}`) })))
async function add() {
  if (!props.item) return
  saving.value = true
  try {
    await api.post(`/equipment/${props.item.id}/events`, {
      type: form.type,
      doneOn: form.doneOn,
      validUntil: form.validUntil || null,
      documentNumber: form.documentNumber.trim() || null,
      performedBy: form.performedBy.trim() || null,
      cost: form.cost ? Number(form.cost) : null,
      note: form.note.trim() || null,
    })
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    Object.assign(form, { documentNumber: '', performedBy: '', cost: '', note: '', validUntil: '' })
    await load()
    emit('changed')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="t('equipment.log')" :description="props.item?.name" :ui="{ content: 'sm:max-w-3xl' }">
    <template #body>
      <div class="space-y-4">
        <div v-if="canManage" class="grid gap-3 rounded-md border border-default p-3 sm:grid-cols-3">
          <UFormField :label="t('equipment.eventType')"><USelect v-model="form.type" :items="typeItems" class="w-full" /></UFormField>
          <UFormField :label="t('equipment.doneOn')"><UInput v-model="form.doneOn" type="date" class="w-full" /></UFormField>
          <UFormField v-if="form.type === 'VERIFICATION'" :label="t('equipment.validUntil')"><UInput v-model="form.validUntil" type="date" class="w-full" /></UFormField>
          <UFormField :label="t('equipment.documentNumber')"><UInput v-model="form.documentNumber" class="w-full" /></UFormField>
          <UFormField :label="t('equipment.performedBy')"><UInput v-model="form.performedBy" class="w-full" /></UFormField>
          <UFormField :label="t('equipment.cost')"><UInput v-model="form.cost" type="number" min="0" class="w-full" /></UFormField>
          <UFormField :label="t('labControl.note')" class="sm:col-span-2"><UInput v-model="form.note" class="w-full" /></UFormField>
          <div class="flex items-end"><UButton block icon="i-lucide-plus" :loading="saving" :label="t('equipment.addEvent')" @click="add" /></div>
        </div>
        <EmptyState v-if="!events.length" icon="i-lucide-history" :title="t('equipment.noEvents')" compact />
        <ul v-else class="divide-y divide-default">
          <li v-for="e in events" :key="e.id" class="py-2 text-sm">
            <p>
              <UBadge variant="subtle" color="neutral" :label="t(`equipment.event.${e.type}`)" />
              <span class="ml-2 tabular">{{ formatDate(e.doneOn) }}</span>
              <span v-if="e.validUntil" class="ml-2 text-muted">{{ t('equipment.validUntilShort', { d: formatDate(e.validUntil) }) }}</span>
              <span v-if="e.documentNumber" class="ml-2 text-muted">№ {{ e.documentNumber }}</span>
            </p>
            <p class="text-xs text-muted">
              {{ [e.performedBy, e.cost !== null ? formatAmount(e.cost) : null, e.note].filter(Boolean).join(' · ') }}
            </p>
          </li>
        </ul>
      </div>
    </template>
  </UModal>
</template>
