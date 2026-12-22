<script setup lang="ts">
import type { LabSampleView } from '~/types/lab'

/** Register tubes for a visit (each gets its own barcode) and print their labels. */
const props = defineProps<{ patientId: string; patientName: string; ticketId?: string | null; ticketNumber?: string | null; replacesSampleId?: string | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ created: [LabSampleView[]] }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()

const TYPES = ['Qon', 'Zardob', 'Siydik', 'Najas', 'Surtma', 'Balg‘am']
const form = reactive({ sampleType: 'Qon', count: 1, note: '', size: '58x40' as '58x40' | '40x30' })
const saving = ref(false)
watch(open, (o) => {
  if (o) Object.assign(form, { sampleType: 'Qon', count: 1, note: '' })
})
async function save() {
  if (!form.sampleType.trim()) return
  saving.value = true
  try {
    const created = await api.post<LabSampleView[]>('/lab-samples', {
      patientId: props.patientId,
      queueTicketId: props.ticketId ?? null,
      replacesSampleId: props.replacesSampleId ?? null,
      sampleType: form.sampleType.trim(),
      count: Number(form.count) || 1,
      note: form.note.trim() || null,
    })
    toast.add({ title: t('laboratory.samples.created', { n: created.length }), color: 'success', icon: 'i-lucide-check' })
    await api.openBlob('/lab-samples/labels', { ids: created.map((s) => s.id), size: form.size })
    open.value = false
    emit('created', created)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="props.replacesSampleId ? t('laboratory.samples.resubmit') : t('laboratory.samples.take')" :description="props.ticketNumber ? `${props.patientName} · ${props.ticketNumber}` : props.patientName">
    <template #body>
      <div class="space-y-3">
        <UFormField :label="t('laboratory.samples.type')" required>
          <UInputMenu v-model="form.sampleType" :items="TYPES" create-item class="w-full" />
        </UFormField>
        <div class="grid grid-cols-2 gap-3">
          <UFormField :label="t('laboratory.samples.count')"><UInput v-model="form.count" type="number" min="1" max="10" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.samples.labelSize')">
            <USelect v-model="form.size" :items="[{ value: '58x40', label: '58 × 40 mm' }, { value: '40x30', label: '40 × 30 mm' }]" class="w-full" />
          </UFormField>
        </div>
        <UFormField :label="t('labControl.note')"><UTextarea v-model="form.note" :rows="2" :maxlength="500" class="w-full" /></UFormField>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton icon="i-lucide-printer" :loading="saving" :label="t('laboratory.samples.saveAndPrint')" @click="save" />
      </div>
    </template>
  </UModal>
</template>
