<script setup lang="ts">
import type { OrgContract, OrgContractUploadResult } from '~/types/api'
import { CLIENT_LIST_ACCEPT, DOCUMENT_ACCEPT } from '~/utils/constants'

/**
 * Create an organization contract (fields + optional contract document + optional client list, one multipart request)
 * or edit the fields of an existing one (JSON). Files of an existing contract are replaced on its detail page.
 */
const props = defineProps<{ contract?: OrgContract | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ created: [OrgContractUploadResult]; updated: [OrgContract] }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { upload, uploading, checkSize } = useUpload()

const isEdit = computed(() => !!props.contract)
const saving = ref(false)
const form = reactive({ contractNumber: '', organization: '', startDate: '', endDate: '', note: '', isActive: true, amountLimit: '', alertPercent: '80' })
const contractFile = ref<File | null>(null)
const clientsFile = ref<File | null>(null)

watch(open, (isOpen) => {
  if (!isOpen) return
  const c = props.contract
  Object.assign(form, {
    contractNumber: c?.contractNumber ?? '',
    organization: c?.organization ?? '',
    startDate: c?.startDate ?? '',
    endDate: c?.endDate ?? '',
    note: c?.note ?? '',
    isActive: c?.isActive ?? true,
    amountLimit: c?.balance ? String(c.balance.amountLimit) : '',
    alertPercent: String(c?.alertPercent ?? 80),
  })
  contractFile.value = null
  clientsFile.value = null
})

/** Empty input means the contract has no amount limit (UInput type="number" may hand back a number). */
const amountValue = computed(() => (String(form.amountLimit ?? '').trim() === '' ? null : Number(form.amountLimit)))

const problem = computed(() => {
  if (!form.contractNumber.trim() || !form.organization.trim()) return t('orgContracts.requiredFields')
  if (form.startDate && form.endDate && form.startDate > form.endDate) return t('orgContracts.periodInvalid')
  if (amountValue.value !== null && (!Number.isFinite(amountValue.value) || amountValue.value < 0)) return t('orgContracts.amountInvalid')
  const pct = Number(form.alertPercent)
  if (!Number.isInteger(pct) || pct < 1 || pct > 99) return t('orgContracts.alertPercentInvalid')
  return null
})

async function save() {
  if (problem.value) {
    toast.add({ title: problem.value, color: 'warning', icon: 'i-lucide-circle-alert' })
    return
  }
  const fields = {
    contractNumber: form.contractNumber.trim(),
    organization: form.organization.trim(),
    startDate: form.startDate || null,
    endDate: form.endDate || null,
    note: form.note.trim() || null,
    isActive: form.isActive,
    amountLimit: amountValue.value,
    alertPercent: Number(form.alertPercent),
  }
  if (isEdit.value) {
    saving.value = true
    try {
      const saved = await api.patch<OrgContract>(`/organization-contracts/${props.contract!.id}`, fields)
      toast.add({ title: t('orgContracts.toast.updated'), color: 'success', icon: 'i-lucide-check' })
      open.value = false
      emit('updated', saved)
    } finally {
      saving.value = false
    }
    return
  }
  if (!checkSize(contractFile.value, clientsFile.value)) return
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) if (value !== null) data.append(key, String(value))
  if (contractFile.value) data.append('contract', contractFile.value)
  if (clientsFile.value) data.append('clients', clientsFile.value)
  const result = await upload<OrgContractUploadResult>('/organization-contracts', data)
  toast.add({ title: t('orgContracts.toast.created'), color: 'success', icon: 'i-lucide-check' })
  open.value = false
  emit('created', result)
}
</script>

<template>
  <UModal v-model:open="open" :title="isEdit ? t('orgContracts.edit') : t('orgContracts.create')" :ui="{ content: 'sm:max-w-2xl' }">
    <template #body>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField :label="t('orgContracts.number')" required>
          <UInput v-model="form.contractNumber" icon="i-lucide-hash" :maxlength="100" class="w-full" autofocus />
        </UFormField>
        <UFormField :label="t('orgContracts.organization')" required>
          <UInput v-model="form.organization" icon="i-lucide-building-2" :maxlength="255" class="w-full" />
        </UFormField>
        <UFormField :label="t('orgContracts.startDate')" :hint="t('orgContracts.optional')">
          <UInput v-model="form.startDate" type="date" class="w-full" />
        </UFormField>
        <UFormField :label="t('orgContracts.endDate')" :hint="t('orgContracts.optional')">
          <UInput v-model="form.endDate" type="date" :min="form.startDate || undefined" class="w-full" />
        </UFormField>
        <UFormField :label="t('orgContracts.amountLimit')" :hint="t('orgContracts.optional')" :description="t('orgContracts.amountLimitHint')">
          <UInput v-model="form.amountLimit" type="number" min="0" step="0.01" icon="i-lucide-banknote" class="w-full" />
        </UFormField>
        <UFormField :label="t('orgContracts.alertPercent')" :description="t('orgContracts.alertPercentHint')">
          <UInput v-model="form.alertPercent" type="number" min="1" max="99" step="1" icon="i-lucide-percent" :disabled="amountValue === null" class="w-full" />
        </UFormField>
        <UFormField :label="t('orgContracts.note')" class="sm:col-span-2">
          <UTextarea v-model="form.note" :rows="2" :maxlength="2000" class="w-full" />
        </UFormField>
        <div class="sm:col-span-2">
          <USwitch v-model="form.isActive" :label="t('orgContracts.isActive')" :description="t('orgContracts.isActiveHint')" />
        </div>
        <template v-if="!isEdit">
          <UFormField :label="t('orgContracts.file')" :description="t('orgContracts.fileHint')" class="sm:col-span-2">
            <UFileUpload
              v-model="contractFile"
              :accept="DOCUMENT_ACCEPT"
              :file-image="false"
              layout="list"
              icon="i-lucide-file-text"
              :label="t('orgContracts.dropFile')"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('orgContracts.clientsFile')" :description="t('orgContracts.clientsFileHint')" class="sm:col-span-2">
            <UFileUpload
              v-model="clientsFile"
              :accept="CLIENT_LIST_ACCEPT"
              :file-image="false"
              layout="list"
              icon="i-lucide-sheet"
              :label="t('orgContracts.dropFile')"
              class="w-full"
            />
          </UFormField>
        </template>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton icon="i-lucide-save" :loading="saving || uploading" :label="t('common.save')" @click="save" />
      </div>
    </template>
  </UModal>
</template>
