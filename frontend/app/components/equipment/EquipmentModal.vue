<script setup lang="ts">
import type { EquipmentStatus, EquipmentView } from '~/types/lab'

/** Create / edit a device with its verification and service intervals. */
const props = defineProps<{ item: EquipmentView | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [] }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { store, departmentOptions } = useLookupOptions()

const fields = ['name', 'model', 'manufacturer', 'serialNumber', 'inventoryNumber', 'location', 'commissionedOn', 'lastVerifiedOn', 'nextVerificationOn', 'lastServicedOn', 'nextServiceOn', 'note'] as const
const form = reactive<Record<(typeof fields)[number] | 'verificationIntervalMonths' | 'serviceIntervalMonths', string> & { status: EquipmentStatus; departmentId?: string }>({
  name: '', model: '', manufacturer: '', serialNumber: '', inventoryNumber: '', location: '', commissionedOn: '', lastVerifiedOn: '', nextVerificationOn: '',
  lastServicedOn: '', nextServiceOn: '', note: '', verificationIntervalMonths: '12', serviceIntervalMonths: '', status: 'ACTIVE', departmentId: undefined,
})
const saving = ref(false)
watch(open, (o) => {
  if (!o) return
  void store.loadDepartments().catch(() => undefined)
  const x = props.item
  for (const f of fields) form[f] = (x?.[f] as string | null | undefined) ?? ''
  form.verificationIntervalMonths = x ? String(x.verificationIntervalMonths ?? '') : '12'
  form.serviceIntervalMonths = String(x?.serviceIntervalMonths ?? '')
  form.status = x?.status ?? 'ACTIVE'
  form.departmentId = x?.departmentId ?? undefined
})
const statusItems = computed(() => (['ACTIVE', 'REPAIR', 'DECOMMISSIONED'] as const).map((s) => ({ value: s, label: t(`equipment.status.${s}`) })))
async function save() {
  if (!form.name.trim()) {
    toast.add({ title: t('equipment.nameRequired'), color: 'warning' })
    return
  }
  const body: Record<string, unknown> = { status: form.status, departmentId: form.departmentId ?? null }
  for (const f of fields) body[f] = form[f].trim() || null
  body.verificationIntervalMonths = form.verificationIntervalMonths ? Number(form.verificationIntervalMonths) : null
  body.serviceIntervalMonths = form.serviceIntervalMonths ? Number(form.serviceIntervalMonths) : null
  saving.value = true
  try {
    if (props.item) await api.patch(`/equipment/${props.item.id}`, body)
    else await api.post('/equipment', body)
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    emit('saved')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="props.item ? t('equipment.edit') : t('equipment.create')" :ui="{ content: 'sm:max-w-3xl' }">
    <template #body>
      <div class="grid gap-3 sm:grid-cols-3">
        <UFormField :label="t('equipment.name')" required class="sm:col-span-2"><UInput v-model="form.name" class="w-full" /></UFormField>
        <UFormField :label="t('common.status')"><USelect v-model="form.status" :items="statusItems" class="w-full" /></UFormField>
        <UFormField :label="t('equipment.model')"><UInput v-model="form.model" class="w-full" /></UFormField>
        <UFormField :label="t('equipment.manufacturer')"><UInput v-model="form.manufacturer" class="w-full" /></UFormField>
        <UFormField :label="t('equipment.serialNumber')"><UInput v-model="form.serialNumber" class="w-full" /></UFormField>
        <UFormField :label="t('equipment.inventoryNumber')"><UInput v-model="form.inventoryNumber" class="w-full" /></UFormField>
        <UFormField :label="t('equipment.department')"><USelectMenu v-model="form.departmentId" :items="departmentOptions" value-key="value" clear class="w-full" /></UFormField>
        <UFormField :label="t('equipment.location')"><UInput v-model="form.location" class="w-full" /></UFormField>
        <UFormField :label="t('equipment.verificationInterval')"><UInput v-model="form.verificationIntervalMonths" type="number" min="1" max="120" class="w-full" /></UFormField>
        <UFormField :label="t('equipment.lastVerifiedOn')"><UInput v-model="form.lastVerifiedOn" type="date" class="w-full" /></UFormField>
        <UFormField :label="t('equipment.nextVerificationOn')" :hint="t('equipment.autoHint')"><UInput v-model="form.nextVerificationOn" type="date" class="w-full" /></UFormField>
        <UFormField :label="t('equipment.serviceInterval')"><UInput v-model="form.serviceIntervalMonths" type="number" min="1" max="120" class="w-full" /></UFormField>
        <UFormField :label="t('equipment.lastServicedOn')"><UInput v-model="form.lastServicedOn" type="date" class="w-full" /></UFormField>
        <UFormField :label="t('equipment.nextServiceOn')" :hint="t('equipment.autoHint')"><UInput v-model="form.nextServiceOn" type="date" class="w-full" /></UFormField>
        <UFormField :label="t('equipment.commissionedOn')"><UInput v-model="form.commissionedOn" type="date" class="w-full" /></UFormField>
        <UFormField :label="t('labControl.note')" class="sm:col-span-2"><UTextarea v-model="form.note" :rows="2" :maxlength="1000" class="w-full" /></UFormField>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton icon="i-lucide-save" :loading="saving" :label="t('common.save')" @click="save" />
      </div>
    </template>
  </UModal>
</template>
