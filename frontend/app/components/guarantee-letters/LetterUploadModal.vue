<script setup lang="ts">
import type { GuaranteeLetter, GuaranteeLetterKind, OrgContractOption } from '~/types/api'
import { GUARANTEE_LETTER_KINDS } from '~/types/api'
import { DOCUMENT_ACCEPT } from '~/utils/constants'

/** Upload a guarantee letter or a template: file (≤ 15 MB) + kind, optional title, organization contract and note. */
const props = defineProps<{ kind?: GuaranteeLetterKind }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ uploaded: [GuaranteeLetter] }>()
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { upload, uploading, checkSize } = useUpload()

const form = reactive({ kind: 'LETTER' as GuaranteeLetterKind, title: '', contractId: undefined as string | undefined, note: '' })
const file = ref<File | null>(null)
const contracts = ref<OrgContractOption[]>([])
/** The contract list is readable with one of these (GET /organization-contracts/options). */
const canPickContract = computed(() => auth.can('CONTRACTS_VIEW', 'PAYMENTS_CREATE', 'PAYMENTS_EDIT'))

const kindItems = computed(() => GUARANTEE_LETTER_KINDS.map((k) => ({ value: k, label: t(`guaranteeLetters.kinds.${k}`) })))
const contractItems = computed(() =>
  contracts.value.map((c) => ({ value: c.id, label: c.organization ? `${c.contractNumber} · ${c.organization}` : c.contractNumber })),
)

watch(open, async (isOpen) => {
  if (!isOpen) return
  Object.assign(form, { kind: props.kind ?? 'LETTER', title: '', contractId: undefined, note: '' })
  file.value = null
  if (canPickContract.value && !contracts.value.length) {
    contracts.value = await api.get<OrgContractOption[]>('/organization-contracts/options').catch(() => [])
  }
})

async function save() {
  if (!file.value) {
    toast.add({ title: t('guaranteeLetters.fileRequired'), color: 'warning', icon: 'i-lucide-circle-alert' })
    return
  }
  if (!checkSize(file.value)) return
  const data = new FormData()
  data.append('kind', form.kind)
  if (form.title.trim()) data.append('title', form.title.trim())
  if (form.contractId) data.append('contractId', form.contractId)
  if (form.note.trim()) data.append('note', form.note.trim())
  data.append('file', file.value)
  const saved = await upload<GuaranteeLetter>('/guarantee-letters', data)
  toast.add({ title: t('guaranteeLetters.uploaded'), color: 'success', icon: 'i-lucide-check' })
  open.value = false
  emit('uploaded', saved)
}
</script>

<template>
  <UModal v-model:open="open" :title="t('guaranteeLetters.upload')" :ui="{ content: 'sm:max-w-xl' }">
    <template #body>
      <div class="space-y-4">
        <URadioGroup v-model="form.kind" :items="kindItems" orientation="horizontal" variant="table" />
        <UFormField :label="t('guaranteeLetters.file')" :description="t('guaranteeLetters.fileHint')" required>
          <UFileUpload v-model="file" :accept="DOCUMENT_ACCEPT" :file-image="false" layout="list" icon="i-lucide-file-up" :label="t('orgContracts.dropFile')" class="w-full" />
        </UFormField>
        <UFormField :label="t('guaranteeLetters.titleLabel')" :hint="t('guaranteeLetters.titleHint')">
          <UInput v-model="form.title" :maxlength="200" class="w-full" />
        </UFormField>
        <UFormField v-if="canPickContract" :label="t('guaranteeLetters.contract')" :hint="t('orgContracts.optional')">
          <USelectMenu
            v-model="form.contractId"
            :items="contractItems"
            value-key="value"
            clear
            icon="i-lucide-building-2"
            :placeholder="t('orgContracts.select.placeholder')"
            :search-input="{ placeholder: t('common.search') }"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('guaranteeLetters.note')">
          <UTextarea v-model="form.note" :rows="2" :maxlength="500" class="w-full" />
        </UFormField>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton icon="i-lucide-upload" :loading="uploading" :label="t('guaranteeLetters.upload')" @click="save" />
      </div>
    </template>
  </UModal>
</template>
