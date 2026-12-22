<script setup lang="ts">
import type { LabResult } from '~/types/api'
import { RESULT_ACCEPT } from '~/utils/constants'

/**
 * Upload a lab result (PDF or photo, ≤ 15 MB) for a patient, optionally for one visit (the laborant's pending list).
 * Empty title → the backend uses the visit's service names.
 */
const props = defineProps<{
  patientId: string
  patientName: string
  ticket?: { id: string; ticketNumber: string; services: string[] } | null
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ uploaded: [LabResult] }>()
const { t } = useI18n()
const toast = useToast()
const { upload, uploading, checkSize } = useUpload()

const form = reactive({ title: '', note: '' })
const file = ref<File | null>(null)

watch(open, (isOpen) => {
  if (!isOpen) return
  Object.assign(form, { title: '', note: '' })
  file.value = null
})

async function save() {
  if (!file.value) {
    toast.add({ title: t('labResults.fileRequired'), color: 'warning', icon: 'i-lucide-circle-alert' })
    return
  }
  if (!checkSize(file.value)) return
  const data = new FormData()
  data.append('patientId', props.patientId)
  if (props.ticket) data.append('queueTicketId', props.ticket.id)
  if (form.title.trim()) data.append('title', form.title.trim())
  if (form.note.trim()) data.append('note', form.note.trim())
  data.append('file', file.value)
  const saved = await upload<LabResult>('/lab-results', data)
  toast.add({ title: t('labResults.uploaded'), description: saved.title, color: 'success', icon: 'i-lucide-check' })
  open.value = false
  emit('uploaded', saved)
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('labResults.uploadFor', { name: props.patientName })"
    :description="props.ticket ? `${props.ticket.ticketNumber} · ${props.ticket.services.join(', ')}` : undefined"
    :ui="{ content: 'sm:max-w-xl' }"
  >
    <template #body>
      <div class="space-y-4">
        <UFormField :label="t('labResults.file')" :description="t('labResults.fileHint')" required>
          <UFileUpload v-model="file" :accept="RESULT_ACCEPT" :file-image="false" layout="list" icon="i-lucide-file-up" :label="t('labResults.dropFile')" class="w-full" />
        </UFormField>
        <UFormField :label="t('labResults.titleLabel')" :hint="t('labResults.titleHint')">
          <UInput v-model="form.title" :maxlength="200" :placeholder="props.ticket?.services.join(', ')" class="w-full" />
        </UFormField>
        <UFormField :label="t('labResults.note')" :hint="t('labResults.noteHint')">
          <UTextarea v-model="form.note" :rows="2" :maxlength="500" class="w-full" />
        </UFormField>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton icon="i-lucide-upload" :loading="uploading" :label="t('labResults.upload')" @click="save" />
      </div>
    </template>
  </UModal>
</template>
